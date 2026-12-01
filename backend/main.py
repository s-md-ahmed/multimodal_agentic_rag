import logging
import os
import shutil
import threading
import time
import uuid
from pathlib import Path

from fastapi import FastAPI, UploadFile, File, Form, Header, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel

from services.parser import parse_pdf, PDFRejected
from services.rag_engine import create_session_agent

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("pdf_rag")

app = FastAPI(title="PDF Vision RAG Agent")

# The frontend is served from this same app (same origin), so no CORS middleware is needed.

SESSIONS = {}
UPLOAD_BASE_DIR = "/tmp/pdf_sessions"
MAX_UPLOAD_MB = 20
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
SESSION_TTL_SECONDS = 60 * 60  # sessions and their temp files expire after 1 hour

# Resolve absolute path to frontend directory
BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"

class ChatResponse(BaseModel):
    response: str
    session_id: str


def cleanup_expired_sessions():
    """Deletes sessions (memory + temp files) older than SESSION_TTL_SECONDS."""
    now = time.time()
    for sid, data in list(SESSIONS.items()):
        if now - data["created"] > SESSION_TTL_SECONDS:
            SESSIONS.pop(sid, None)
            shutil.rmtree(data["dir"], ignore_errors=True)


def agent_http_error(e: Exception) -> HTTPException:
    """Logs the real error on the server and returns a safe, friendly message to the client."""
    logger.exception("Agent error")
    code = getattr(e, "code", None)
    message = str(e).lower()
    if code == 429:
        return HTTPException(
            status_code=429,
            detail="Gemini rate limit or quota reached for your API key. Wait a minute and try again.",
        )
    if code in (400, 401, 403) and "api key" in message:
        return HTTPException(
            status_code=401,
            detail="Your Gemini API key was rejected. Please check that it is correct.",
        )
    return HTTPException(
        status_code=500,
        detail="The agent could not complete this request. Please try again.",
    )


# Note: plain `def` (not `async def`) so FastAPI runs these in a threadpool.
# The Gemini and PyMuPDF calls are blocking and would freeze the server if run in the event loop.
@app.post("/upload-pdf")
def upload_pdf(
    file: UploadFile = File(...),
    x_gemini_api_key: str = Header(..., alias="X-Gemini-Api-Key")
):
    cleanup_expired_sessions()

    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")

    session_id = str(uuid.uuid4())
    session_dir = os.path.join(UPLOAD_BASE_DIR, session_id)
    os.makedirs(session_dir, exist_ok=True)

    temp_pdf_path = os.path.join(session_dir, "document.pdf")

    try:
        size = 0
        with open(temp_pdf_path, "wb") as buffer:
            while chunk := file.file.read(1024 * 1024):
                if size == 0 and b"%PDF" not in chunk[:1024]:
                    raise PDFRejected("That file does not look like a valid PDF.")
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise PDFRejected(f"File too large. The limit is {MAX_UPLOAD_MB} MB.")
                buffer.write(chunk)
        if size == 0:
            raise PDFRejected("The uploaded file is empty.")

        pages = parse_pdf(temp_pdf_path, session_dir)
    except PDFRejected as e:
        shutil.rmtree(session_dir, ignore_errors=True)
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        logger.exception("Failed to parse PDF")
        shutil.rmtree(session_dir, ignore_errors=True)
        raise HTTPException(
            status_code=500,
            detail="Could not process this PDF. The file may be corrupted.",
        )

    SESSIONS[session_id] = {
        "dir": session_dir,
        "history": [],
        "created": time.time(),
        "lock": threading.Lock(),
    }

    return {
        "session_id": session_id,
        "message": f"Successfully processed {len(pages)} pages.",
        "pages": pages
    }

@app.post("/chat-with-pdf", response_model=ChatResponse)
def chat_with_pdf(
    prompt: str = Form(...),
    session_id: str = Form(...),
    x_gemini_api_key: str = Header(..., alias="X-Gemini-Api-Key")
):
    cleanup_expired_sessions()

    session_data = SESSIONS.get(session_id)
    if session_data is None:
        raise HTTPException(status_code=404, detail="Session not found or expired.")

    # Prevents two simultaneous questions from overwriting each other's chat history
    if not session_data["lock"].acquire(blocking=False):
        raise HTTPException(
            status_code=409,
            detail="Still working on your previous question. Please wait a moment.",
        )

    try:
        session_dir = session_data["dir"]
        chat_history = session_data["history"]

        chat = create_session_agent(
            api_key=x_gemini_api_key, 
            session_dir=session_dir,
            chat_history=chat_history
        )

        response = chat.send_message(prompt)

        if not response.text or not response.text.strip():
            force_text_response = chat.send_message(
                "Based on the tool calls and page inspections performed so far, "
                "provide a complete answer right now. Do NOT call any more tools."
            )
            final_text = force_text_response.text
        else:
            final_text = response.text

        session_data["history"] = chat.get_history()

        if not final_text or not final_text.strip():
            final_text = "Analysis completed, but no text could be generated from the selected pages."

        return ChatResponse(response=final_text, session_id=session_id)

    except Exception as e:
        raise agent_http_error(e)
    finally:
        session_data["lock"].release()

# Mount static frontend assets
app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")

# Serve index.html at root route
@app.get("/")
async def serve_ui():
    index_path = FRONTEND_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="index.html not found in frontend directory.")
    return FileResponse(index_path)
