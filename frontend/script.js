document.addEventListener("DOMContentLoaded", () => {
    const uploadCard = document.getElementById("upload-card");
    const uploadForm = document.getElementById("upload-form");
    const pdfFileInput = document.getElementById("pdf-file");
    const apiKeyInput = document.getElementById("api-key");
    const startBtn = document.getElementById("start-button");
    
    const chatWorkspace = document.getElementById("chat-workspace");
    const chatForm = document.getElementById("chat-form");
    const userInput = document.getElementById("user-input");
    const chatMessages = document.getElementById("chat-messages");
    const backBtn = document.getElementById("back-to-upload-btn");

    let activeSessionId = null;
    const API_BASE_URL = window.location.origin;

    uploadForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const apiKey = apiKeyInput.value.trim();
        const file = pdfFileInput.files[0];

        if (!apiKey || !file) {
            alert("Please provide both an API Key and a PDF file.");
            return;
        }

        const formData = new FormData();
        formData.append("file", file);

        startBtn.disabled = true;
        startBtn.textContent = "Processing PDF...";

        try {
            const res = await fetch(`${API_BASE_URL}/upload-pdf`, {
                method: "POST",
                headers: { "X-Gemini-Api-Key": apiKey },
                body: formData
            });

            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.detail || "Upload failed");
            }

            const data = await res.json();
            activeSessionId = data.session_id;

            uploadCard.style.display = "none";
            chatWorkspace.style.display = "flex";
            chatMessages.innerHTML = "";
            appendMessage("agent-message", `PDF uploaded successfully. ${data.message}`);
        } catch (error) {
            alert(`Error: ${error.message}`);
        } finally {
            startBtn.disabled = false;
            startBtn.textContent = "Upload & Start Chat";
        }
    });

    chatForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const promptText = userInput.value.trim();
        const apiKey = apiKeyInput.value.trim();

        if (!promptText || !activeSessionId) return;

        appendMessage("user-message", promptText);
        userInput.value = "";

        const formData = new FormData();
        formData.append("prompt", promptText);
        formData.append("session_id", activeSessionId);

        const thinkingMsg = appendMessage("agent-message thinking-bubble", "Analyzing PDF pages...");
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 90000); // 90s guard

        try {
            const res = await fetch(`${API_BASE_URL}/chat-with-pdf`, {
                method: "POST",
                headers: { "X-Gemini-Api-Key": apiKey },
                body: formData,
                signal: controller.signal
            });

            thinkingMsg.remove();

            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.detail || "Chat request failed");
            }

            const data = await res.json();
            appendMessage("agent-message", data.response);
        } catch (error) {
            if (thinkingMsg) thinkingMsg.remove();
            if (error.name === "AbortError") {
                appendMessage("agent-message", "Error: Request timed out after 90 seconds. Try a shorter question or retry.");
            } else {
                appendMessage("agent-message", `Error: ${error.message}`);
            }
        } finally {
            clearTimeout(timeoutId);
        }
    });

    backBtn.addEventListener("click", () => {
        chatWorkspace.style.display = "none";
        uploadCard.style.display = "block";
        activeSessionId = null;
    });

    function formatChemicalSubscripts(str) {
        return str
            .replace(/\\text\{([^}]+)\}/g, "$1")
            .replace(/([A-Za-z)\]])_\{?(\d+)\}?/g, "$1<sub>$2</sub>");
    }

    function appendMessage(className, text) {
        const msgDiv = document.createElement("div");
        msgDiv.className = `message ${className}`;
        
        // Clean up Markdown symbols cleanly while retaining formatting structure
        const cleanText = text
            .replace(/\*\*/g, "")                 // Removes bold **
            .replace(/\*([^*\n]+)\*/g, "$1")    // Removes italic *...*
            .replace(/###\s?/g, "")               // Removes header ###
            .replace(/^\s*[\*\-]\s+/gm, "• ");    // Replaces markdown list bullets with clean bullet points

        if (window.katex) {
            const parts = cleanText.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
            const fragment = document.createDocumentFragment();

            for (const part of parts) {
                if (!part) continue;

                if (part.startsWith("$$") && part.endsWith("$$")) {
                    const span = document.createElement("span");
                    span.style.display = "block";
                    const expr = part.slice(2, -2).trim();
                    try {
                        katex.render(expr, span, { displayMode: true, throwOnError: false });
                        fragment.appendChild(span);
                    } catch {
                        span.innerHTML = formatChemicalSubscripts(expr);
                        fragment.appendChild(span);
                    }
                } else if (part.startsWith("$") && part.endsWith("$") && part.length > 2) {
                    const span = document.createElement("span");
                    const expr = part.slice(1, -1).trim();
                    try {
                        katex.render(expr, span, { displayMode: false, throwOnError: false });
                        fragment.appendChild(span);
                    } catch {
                        span.innerHTML = formatChemicalSubscripts(expr);
                        fragment.appendChild(span);
                    }
                } else {
                    const textNode = document.createElement("span");
                    textNode.textContent = part;
                    fragment.appendChild(textNode);
                }
            }

            msgDiv.appendChild(fragment);
        } else {
            msgDiv.textContent = cleanText;
        }

        chatMessages.appendChild(msgDiv);
        chatMessages.scrollTop = chatMessages.scrollHeight;
        return msgDiv;
    }
});
