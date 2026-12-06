# Multimodal RAG Assistant

A full-stack, production-ready Retrieval-Augmented Generation (RAG) application that bypasses traditional text-extraction limits by using multimodal vision models to read and reason over PDF documents. 

**Live Demo:** [https://multimodal-agentic-rag-3-hoe1.onrender.com/](https://multimodal-agentic-rag-3-hoe1.onrender.com/)  
*(Note: Hosted on a free-tier instance, so please allow a few seconds for the server to spin up on an initial request.)*

---

## The Modern Document Reality (Why Multimodal RAG?)
Real-world enterprise documents (financial reports, research papers, architectural specs, and invoices) are fundamentally **visual**. Traditional RAG pipelines rely on text-extraction and vector chunking, which completely destroy spatial layouts, data tables, and charts. This project adopts a **multimodal-first architecture**—treating document pages as rich visual artifacts rather than flat text strings—allowing an autonomous agent to inspect layouts, read charts natively, and reason over documents the exact way a human engineer would.

---

## System Architecture & Workflow
Traditional text-based RAG pipelines often break when encountering complex layouts, multi-column text, data tables, or charts. This application solves that by converting PDFs into high-resolution images and letting an intelligent agent visually inspect them.

<img width="4093" height="7817" alt="diagram (1)" src="https://github.com/user-attachments/assets/a2d1c744-6e6c-417d-b829-48243971ba4d" />


### Why This Architecture? (Design Decisions & Trade-offs)
- **Why Visual RAG over Traditional Vector Embeddings?**
  - *The Problem:* Traditional RAG chops PDFs into raw text chunks and embeds them into a vector database. When documents contain data tables, charts, or multi-column layouts, text extraction scrambles the reading order, completely breaking table rows and visual data.
  - *The Solution:* Rasterizing pages into high-resolution JPEGs and letting a multimodal LLM read them directly preserves 100% of the spatial and structural layout.

- **Why a Structural JSON Manifest Instead of Blind Multi-Page Scanning?**
  - *The Problem:* Passing all page images of a PDF to an LLM simultaneously blows past token limits and incurs massive latency and cost.
  - *The Solution:* The parser generates a lightweight `manifest.json` containing text previews and `has_images` flags. The agent calls `list_available_pages` first, allowing it to act like a smart index lookup and target *only* the exact page needed.

- **Why Strict Tool Limits (`maximum_remote_calls=2`)?**
  - *The Problem:* Autonomous agents left unchecked can fall into infinite tool-calling loops, repeatedly querying the same pages and burning through rate limits.
  - *The Solution:* Enforcing a hard ceiling on remote tool calls guarantees deterministic completion and prevents runaway execution costs.

- **Why Client-Side BYOK (Bring Your Own Key) via Request Headers?**
  - *The Problem:* Hardconfiguring API keys or storing user keys in a database introduces massive security liabilities and violates privacy best practices.
  - *The Solution:* Keys are passed securely via custom HTTP headers (`X-Gemini-Api-Key`), injected directly into runtime closures for that specific session, and never touched by persistent server storage.

---
## Demo

- **Live Walkthrough Video:** [Watch the Demo on Google Drive](https://drive.google.com/file/d/1KgHWiDNyuKh7ebiFcnZntr6rcPfC-mcs/view?usp=sharing)
- **Tested Scenario:** Uploaded a 22-page chemistry PDF, extracted grounded chemical formulas and IUPAC nomenclature (`methanamine`, `aniline`), and verified strict abstention on out-of-document queries (`"what is quantum computing"`).

![Grounded Formula Extraction](<img width="1842" height="544" alt="image" src="https://github.com/user-attachments/assets/4cf6a5f6-25e7-4364-bfd4-45707d2c165b" />
)
![Out-of-Document Guardrail](<img width="1754" height="376" alt="image" src="https://github.com/user-attachments/assets/9d6476db-db3e-4643-b766-207ba00e494b" />
)

## Engineering Guarantees & System Behavior

- **Bounded Tool Loop:** Enforces `maximum_remote_calls=2` per turn (`list_available_pages` → `query_pdf_page`) to prevent runaway agent loops and keep latency/API usage predictable.
- **Strict Document Grounding:** System-level abstention guardrails force the agent to return `"This topic is not covered in the uploaded PDF."` whenever a query falls outside the manifest and inspected pages.
- **No Chunking or Vector DB Overhead:** Uses `PyMuPDF` page rasterization + a lightweight `manifest.json` index so tables, diagrams, and chemical structures are read visually rather than broken by text splitters.
- **Frontend Reliability:** Includes a 90-second `AbortController` request timeout, Markdown table parsing, and chemical formula subscript formatting (`CH₃NH₂`, `C₆H₅NH₂`).
## Core Features
- **Multimodal Visual RAG:** Rasterizes PDF pages into images so the model can visually interpret layout, formatting, and tables.
- **Dynamic Tool-Use Agent:** Utilizes custom Python function bindings (`list_available_pages` and `query_pdf_page`) to give the LLM workspace navigation capabilities.
- **Bring Your Own Key (BYOK) Security:** Client-side API keys are passed securely via custom headers and injected into runtime closures, preventing hardcoded secrets on the server.
- **Resilient Error Handling:** Intercepts missing session IDs (`404`) and file parsing exceptions, safely purging temporary `/tmp/` directories before returning sanitized error details to prevent internal path leakage.
- **Cloud Deployment Ready:** Fully containerized via Docker and deployed on Render.

---

## Tech Stack
- **Backend:** FastAPI, Uvicorn, PyMuPDF (`fitz`), Python-Dotenv, Pydantic
- **AI / ML:** Google GenAI SDK (`google-genai`), Pillow (`PIL`)
- **Frontend:** Vanilla HTML5, CSS3, Modern JavaScript (`Fetch API`)
- **Infrastructure:** Docker (`python:3.12-slim`), Render

---

## Project Structure
```text
├── backend/
│   ├── main.py             # FastAPI entrypoint, routing, session mgmt & dynamic agent creation
│   └── services/
│       ├── parser.py       # Handles PDF-to-image conversion using PyMuPDF
│       └── rag_engine.py   # Core agent logic, tools definition, and Gemini API bindings
├── frontend/
│   ├── index.html          # UI shell containing API key bar, upload panel, and chat interface
│   ├── style.css           # Modern dark-mode styling
│   └── script.js           # Client-side state handling, file uploads, and chat loop
├── requirements.txt        # Python package dependencies
└── Dockerfile              # Container configuration file
## Local Setup & Running

### Option 1: Run with Docker

```bash
docker build -t multimodal-rag-assistant .
docker run -p 8000:8000 multimodal-rag-assistant

```

### Option 2: Run Locally with Python

```bash
python -m venv .venv
source .venv/bin/activate  # On Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000

```

Open `http://localhost:8000`, enter your Gemini API key in the UI bar (sent via `X-Gemini-Api-Key`), upload a PDF, and start asking questions.

---

## Evaluation & System Benchmarks

Because this architecture uses a structural `manifest.json` (`list_available_pages`) and targeted visual page inspection (`query_pdf_page`) rather than text chunking and vector embeddings, text-retriever metrics such as RAGAS chunk recall do not match how the pipeline works. The live Render deployment was evaluated across **5 multimodal capability categories (13 verified test cases across multi-page PDFs up to 21 pages)**:

| Capability Category | Verified Test Scenarios | Document Scope | Outcome |
| --- | --- | --- | --- |
| **Multi-Occurrence Visual Tracking** | Located 1st, 2nd, and 3rd occurrences of `sample-clouds-400x300.jpg` (Pages 3, 9, 15) and described visual elements/colors on Pages 1 & 18 | 18-page visual test PDF | **5 / 5 Passed** |
| **Chart Reading & Arithmetic** | Extracted bar colors and Q1/Q2 revenue values (`$120k` -> `$150k` / `$140k`) and computed exact `+25%` revenue growth | Multi-page chart & table PDF | **3 / 3 Passed** |
| **Structured Table Lookup** | Extracted semester-specific SGPA & CGPA values across separate grade-card pages (Pages 4 & 6) | 8-page academic transcript | **2 / 2 Passed** |
| **Domain Synthesis & Summarization** | Synthesized iron oxide extraction stages (`Fe2O3`, `Fe3O4` blast furnace workflow) and summarized a convocation application form | 21-page chemistry text & form PDF | **2 / 2 Passed** |
| **Hallucination Guardrail & Formatting** | Refused out-of-context question (`"what is quantum computing"`) with `"I don't know based on the provided document."` and followed strict `"Yes"` output formatting | Unrelated technical & business PDFs | **2 / 2 Passed** |

### Production Hardening & Bug Fixes

* **Bounded Tool Execution:** Pairing `manifest.json` previews (`has_images` flags) with `maximum_remote_calls=2` prevented runaway tool loops while resolving multi-page lookups up to 21 pages.
* **1-Based Page Citation Normalization:** Addressed an indexing mismatch where an internal 0-based manifest label (`page 0`) surfaced alongside 1-based user citations (`Page 1`).
* **Chemical Formula Rendering:** Fixed frontend post-processing so inline chemical expressions (`Fe2O3`, `Fe3O4`) render cleanly instead of showing raw markup.
