import json
import os
from PIL import Image
from google import genai
from google.genai import types

# Keep primary + fallback, but bound total wall time in main.py
MODELS = ["gemini-3.6-flash", "gemini-3.5-flash-lite"]


def create_session_agent(
    api_key: str,
    session_dir: str,
    chat_history: list | None = None,
    model: str = MODELS[0],
    per_call_timeout_ms: int = 25_000,
):
    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=per_call_timeout_ms),
    )

    def list_available_pages() -> str:
        """Returns manifest.json describing available rendered PDF pages."""
        manifest_path = os.path.join(session_dir, "manifest.json")
        if os.path.exists(manifest_path):
            with open(manifest_path, "r", encoding="utf-8") as f:
                return f.read()
        files = sorted(
            f for f in os.listdir(session_dir)
            if f.lower().endswith((".png", ".jpg", ".jpeg"))
        )
        return json.dumps({"pages": files})

    def query_pdf_page(page_filename: str, query: str) -> str:
        """Inspects one rendered PDF page image using a fast single-shot VLM call."""
        safe_name = os.path.basename(page_filename)
        image_path = os.path.join(session_dir, safe_name)
        if not os.path.exists(image_path):
            return f"Error: Image {safe_name} does not exist."

        try:
            with Image.open(image_path) as img:
                img.thumbnail((1400, 1400))  # Prevents huge payload stalls
                response = client.models.generate_content(
                    model=model,
                    contents=[img, f"Extract only facts relevant to: {query}"],
                )
                return (response.text or "").strip() or "No relevant content on this page."
        except Exception as e:
            return f"Failed to read image: {str(e)}"

    sys_instruction = (
        "You are a document-grounded PDF analysis assistant.\n"
        "1. Call list_available_pages once.\n"
        "2. Call query_pdf_page on at most 1-2 relevant pages.\n"
        "3. Answer concisely using ONLY facts in the PDF.\n"
        "4. If absent, reply: 'This topic is not covered in the uploaded PDF.'"
    )

    chat = client.chats.create(
        model=model,
        history=chat_history or [],
        config=types.GenerateContentConfig(
            system_instruction=sys_instruction,
            tools=[list_available_pages, query_pdf_page],
            temperature=0.1,
            automatic_function_calling=types.AutomaticFunctionCallingConfig(
                maximum_remote_calls=3
            ),
        ),
    )
    return chat
