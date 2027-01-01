document.addEventListener("DOMContentLoaded", () => {
    const uploadCard = document.getElementById("upload-card");
    const uploadForm = document.getElementById("upload-form");
    const pdfFileInput = document.getElementById("pdf-file");
    const apiKeyInput = document.getElementById("api-key");
    const startBtn = document.getElementById("start-button");

    const chatWorkspace = document.getElementById("chat-workspace");
    const chatForm = document.getElementById("chat-form");
    const userInput = document.getElementById("user-input");
    const sendBtn = document.getElementById("send-button");
    const chatMessages = document.getElementById("chat-messages");
    const backBtn = document.getElementById("back-to-upload-btn");

    let activeSessionId = null;
    let isSending = false;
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
                const errText = await res.text();
                let detail = "Upload failed";
                try {
                    detail = JSON.parse(errText).detail || detail;
                } catch {
                    if (errText) detail = errText;
                }
                throw new Error(detail);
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
        if (isSending) return;

        const promptText = userInput.value.trim();
        const apiKey = apiKeyInput.value.trim();

        if (!promptText || !activeSessionId) return;

        isSending = true;
        userInput.disabled = true;
        if (sendBtn) sendBtn.disabled = true;

        appendMessage("user-message", promptText);
        userInput.value = "";

        const formData = new FormData();
        formData.append("prompt", promptText);
        formData.append("session_id", activeSessionId);

        const thinkingMsg = appendMessage("agent-message thinking-bubble", "Analyzing PDF pages...");
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 90000);

        try {
            const res = await fetch(`${API_BASE_URL}/chat-with-pdf`, {
                method: "POST",
                headers: { "X-Gemini-Api-Key": apiKey },
                body: formData,
                signal: controller.signal
            });

            if (thinkingMsg && thinkingMsg.isConnected) thinkingMsg.remove();

            if (!res.ok) {
                const errText = await res.text();
                let detail = `Chat request failed (${res.status})`;
                try {
                    detail = JSON.parse(errText).detail || detail;
                } catch {
                    if (errText) detail = errText.slice(0, 200);
                }
                throw new Error(detail);
            }

            const data = await res.json();
            appendMessage("agent-message", data.response);
        } catch (error) {
            if (thinkingMsg && thinkingMsg.isConnected) thinkingMsg.remove();
            if (error.name === "AbortError") {
                appendMessage("agent-message", "Error: Request timed out after 90 seconds. Try a shorter question or retry.");
            } else {
                appendMessage("agent-message", `Error: ${error.message}`);
            }
        } finally {
            clearTimeout(timeoutId);
            isSending = false;
            userInput.disabled = false;
            if (sendBtn) sendBtn.disabled = false;
            userInput.focus();
        }
    });

    backBtn.addEventListener("click", () => {
        if (isSending) return;
        chatWorkspace.style.display = "none";
        uploadCard.style.display = "block";
        activeSessionId = null;
    });

    function formatChemicalSubscripts(str) {
        return str
            .replace(/\\text\{([^}]+)\}/g, "$1")
            .replace(/([A-Za-z)\]])_\{?(\d+)\}?/g, "$1<sub>$2</sub>");
    }

    function cleanInlineText(text) {
        return text
            .replace(/\*\*/g, "")
            .replace(/\*([^*\n]+)\*/g, "$1")
            .replace(/###\s?/g, "")
            .replace(/^\s*[\*\-]\s+/gm, "• ");
    }

    function renderRichTextIntoContainer(container, rawText) {
        const cleaned = cleanInlineText(rawText);

        if (window.katex) {
            const parts = cleaned.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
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

            container.appendChild(fragment);
        } else {
            container.textContent = cleaned;
        }
    }

    function splitRowCells(line) {
        const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
        return trimmed.split("|").map((cell) => cell.trim());
    }

    function isSeparatorRow(line) {
        const cells = splitRowCells(line);
        return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
    }

    function buildTableElement(tableLines) {
        const table = document.createElement("table");
        table.className = "rag-markdown-table";

        const headerCells = splitRowCells(tableLines[0]);
        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");

        headerCells.forEach((cellText) => {
            const th = document.createElement("th");
            renderRichTextIntoContainer(th, cellText);
            headerRow.appendChild(th);
        });
        thead.appendChild(headerRow);
        table.appendChild(thead);

        const startBodyIdx = tableLines.length > 1 && isSeparatorRow(tableLines[1]) ? 2 : 1;
        if (startBodyIdx < tableLines.length) {
            const tbody = document.createElement("tbody");
            for (let i = startBodyIdx; i < tableLines.length; i++) {
                const rowCells = splitRowCells(tableLines[i]);
                if (!rowCells.length) continue;

                const tr = document.createElement("tr");
                rowCells.forEach((cellText) => {
                    const td = document.createElement("td");
                    renderRichTextIntoContainer(td, cellText);
                    tr.appendChild(td);
                });
                tbody.appendChild(tr);
            }
            table.appendChild(tbody);
        }

        const wrapper = document.createElement("div");
        wrapper.className = "rag-table-wrapper";
        wrapper.appendChild(table);
        return wrapper;
    }

    function appendMessage(className, text) {
        const msgDiv = document.createElement("div");
        msgDiv.className = `message ${className}`;

        const lines = text.split("\n");
        let proseBuffer = [];
        let i = 0;

        const flushProse = () => {
            if (!proseBuffer.length) return;
            renderRichTextIntoContainer(msgDiv, proseBuffer.join("\n"));
            proseBuffer = [];
        };

        while (i < lines.length) {
            const currentLine = lines[i].trim();
            const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : "";

            const startsPipeTable =
                currentLine.includes("|") &&
                (isSeparatorRow(nextLine) || (currentLine.startsWith("|") && currentLine.endsWith("|")));

            if (startsPipeTable) {
                flushProse();
                const tableBlock = [];
                while (i < lines.length && lines[i].trim().includes("|")) {
                    tableBlock.push(lines[i].trim());
                    i++;
                }
                msgDiv.appendChild(buildTableElement(tableBlock));
            } else {
                proseBuffer.push(lines[i]);
                i++;
            }
        }

        flushProse();

        chatMessages.appendChild(msgDiv);
        chatMessages.scrollTop = chatMessages.scrollHeight;
        return msgDiv;
    }
});
