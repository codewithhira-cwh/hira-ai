const status = document.querySelector("#api-status");
const form = document.querySelector("#chat-form");
const promptInput = document.querySelector("#prompt");
const sendButton = document.querySelector("#send-button");
const messagesEl = document.querySelector("#messages");
const chatNote = document.querySelector("#chat-note");

const history = [];
let isSending = false;
let activeController = null;
let lastUserPrompt = "";

function addMessage(role, content) {
  const article = document.createElement("article");
  article.className = `message ${role === "user" ? "user-message" : "assistant-message"}`;
  const label = document.createElement("div");
  label.className = "message-label";
  label.textContent = role === "user" ? "YOU" : "HIRA AI";
  const body = document.createElement("p");
  body.textContent = content;
  article.append(label, body);
  messagesEl.append(article);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return article;
}

function addUserActions(article, historyIndex) {
  const actions = document.createElement("div");
  actions.className = "message-actions";

  const editButton = document.createElement("button");
  editButton.type = "button";
  editButton.textContent = "Edit";
  editButton.addEventListener("click", () => {
    if (isSending || article.querySelector(".message-editor")) return;

    const body = article.querySelector("p");
    if (!body || !history[historyIndex]) return;

    const editor = document.createElement("div");
    editor.className = "message-editor";
    const textarea = document.createElement("textarea");
    textarea.rows = 2;
    textarea.maxLength = 8000;
    textarea.value = history[historyIndex].content;
    textarea.setAttribute("aria-label", "Edit your message");

    const editorActions = document.createElement("div");
    editorActions.className = "editor-actions";
    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.textContent = "Cancel";
    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.textContent = "Save & submit";
    saveButton.className = "editor-save";

    cancelButton.addEventListener("click", () => editor.remove());
    saveButton.addEventListener("click", () => {
      const updatedPrompt = textarea.value.trim();
      if (!updatedPrompt || isSending) {
        textarea.focus();
        return;
      }

      history[historyIndex].content = updatedPrompt;
      history.splice(historyIndex + 1);
      lastUserPrompt = updatedPrompt;

      let next = article.nextElementSibling;
      while (next) {
        const current = next;
        next = next.nextElementSibling;
        current.remove();
      }

      body.textContent = updatedPrompt;
      editor.remove();
      actions.remove();
      addUserActions(article, historyIndex);
      sendMessage(updatedPrompt, { retry: true });
    });

    editorActions.append(cancelButton, saveButton);
    editor.append(textarea, editorActions);
    actions.before(editor);
    textarea.focus();
  });

  actions.append(editButton);
  article.append(actions);
}

function addAssistantActions(article, promptForThisAnswer) {
  const actions = document.createElement("div");
  actions.className = "message-actions";

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.textContent = "Copy";
  copyButton.addEventListener("click", async () => {
    const text = article.querySelector("p")?.textContent || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copyButton.textContent = "Copied";
      window.setTimeout(() => { copyButton.textContent = "Copy"; }, 1400);
    } catch {
      copyButton.textContent = "Copy unavailable";
    }
  });
  actions.append(copyButton);

  const regenerateButton = document.createElement("button");
  regenerateButton.type = "button";
  regenerateButton.textContent = "Regenerate";
  regenerateButton.addEventListener("click", () => {
    if (isSending || !promptForThisAnswer) return;
    const answerIndex = Array.from(messagesEl.children).indexOf(article);
    const userArticle = messagesEl.children[answerIndex - 1];
    const historyIndex = userArticle?.dataset.historyIndex;
    if (historyIndex === undefined) return;
    history.splice(Number(historyIndex) + 1);
    let next = article.nextElementSibling;
    while (next) {
      const current = next;
      next = next.nextElementSibling;
      current.remove();
    }
    article.remove();
    lastUserPrompt = promptForThisAnswer;
    sendMessage(promptForThisAnswer, { retry: true });
  });
  actions.append(regenerateButton);
  article.append(actions);
}

function setBusy(busy) {
  isSending = busy;
  sendButton.disabled = false;
  sendButton.setAttribute("aria-label", busy ? "Stop generating" : "Send message");
  sendButton.title = busy ? "Stop generating" : "Send message";
  sendButton.querySelector("span:first-child").textContent = busy ? "■" : "↑";
  sendButton.classList.toggle("stop-generating", busy);
  promptInput.disabled = busy;
}

async function checkApi() {
  try {
    const response = await fetch("/api/health");
    if (!response.ok) throw new Error("API unavailable");
    const data = await response.json();
    status.textContent = data.providerConfigured ? "AI READY" : "API ONLINE · AI NOT CONFIGURED";
    status.classList.toggle("status-online", Boolean(data.ok));
    chatNote.textContent = data.providerConfigured
      ? "HIRA AI · Built by CODEWITHHIRA"
      : "Backend is online. AI provider setup is still required.";
  } catch {
    status.textContent = "API OFFLINE";
    chatNote.textContent = "Start the HIRA AI server to use chat.";
  }
}

async function sendMessage(content, { retry = false } = {}) {
  if (!content || isSending) return;
  if (!retry) {
    lastUserPrompt = content;
    const historyIndex = history.length;
    history.push({ role: "user", content });
    const userArticle = addMessage("user", content);
    userArticle.dataset.historyIndex = String(historyIndex);
    addUserActions(userArticle, historyIndex);
  }
  setBusy(true);
  activeController = new AbortController();
  const answer = addMessage("assistant", "");
  let received = "";
  try {
    const response = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history }),
      signal: activeController.signal
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Request failed");
    }
    if (!response.body) throw new Error("Streaming is not supported by this connection.");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const data = JSON.parse(line);
        if (data.error) throw new Error(data.error);
        if (data.delta) {
          received += data.delta;
          answer.querySelector("p").textContent = received;
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const data = JSON.parse(buffer);
      if (data.error) throw new Error(data.error);
      if (data.delta) received += data.delta;
    }
    answer.querySelector("p").textContent = received || "Generation stopped.";
    if (received.trim()) {
      history.push({ role: "assistant", content: received.trim() });
      addAssistantActions(answer, lastUserPrompt || content);
    } else {
      answer.remove();
    }
  } catch (error) {
    if (error.name === "AbortError") {
      answer.querySelector("p").textContent = received || "Generation stopped.";
      if (received.trim()) {
        history.push({ role: "assistant", content: received.trim() });
        addAssistantActions(answer, lastUserPrompt || content);
      } else {
        answer.remove();
      }
    } else {
      answer.querySelector("p").textContent = error.message || "Could not reach HIRA AI. Please try again.";
      // Keep the user prompt in history so it can be edited or retried after an error.
    }
  } finally {
    activeController = null;
    setBusy(false);
    promptInput.focus();
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (isSending) {
    activeController?.abort();
    return;
  }
  const content = promptInput.value.trim();
  if (!content) return;
  promptInput.value = "";
  sendMessage(content);
});

function startNewChat() {
  if (isSending) activeController?.abort();
  history.length = 0;
  lastUserPrompt = "";
  messagesEl.replaceChildren();
  addMessage("assistant", "New conversation started. What shall we build?");
  promptInput.focus();
}

promptInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    if (!isSending) form.requestSubmit();
  }
});

document.querySelectorAll(".quick-prompt").forEach((button) => {
  button.addEventListener("click", () => {
    promptInput.value = button.dataset.prompt || "";
    promptInput.focus();
    promptInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
});
promptInput.addEventListener("input", () => {
  promptInput.style.height = "auto";
  promptInput.style.height = Math.min(promptInput.scrollHeight, 130) + "px";
});

const sidebar = document.querySelector("#sidebar");
const sidebarScrim = document.querySelector("#sidebar-scrim");
const openSidebar = () => { sidebar?.classList.add("open"); sidebarScrim?.classList.add("show"); };
const closeSidebar = () => { sidebar?.classList.remove("open"); sidebarScrim?.classList.remove("show"); };
document.querySelector("#sidebar-open")?.addEventListener("click", openSidebar);
document.querySelector("#sidebar-close")?.addEventListener("click", closeSidebar);
sidebarScrim?.addEventListener("click", closeSidebar);
document.querySelector("#side-new-chat")?.addEventListener("click", () => { startNewChat(); closeSidebar(); });
checkApi();
