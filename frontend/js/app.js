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

function addAssistantActions(article) {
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
    if (isSending || !lastUserPrompt) return;
    const lastHistoryMessage = history.at(-1);
    if (lastHistoryMessage?.role === "assistant") history.pop();
    article.remove();
    sendMessage(lastUserPrompt, { retry: true });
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
    history.push({ role: "user", content });
    addMessage("user", content);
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
    if (buffer.trim()) {
      const data = JSON.parse(buffer);
      if (data.error) throw new Error(data.error);
      if (data.delta) received += data.delta;
    }
    answer.querySelector("p").textContent = received || "Generation stopped.";
    if (received.trim()) {
      history.push({ role: "assistant", content: received.trim() });
      addAssistantActions(answer);
    } else if (!received) history.pop();
  } catch (error) {
    if (error.name === "AbortError") {
      answer.querySelector("p").textContent = received || "Generation stopped.";
      if (received.trim()) {
        history.push({ role: "assistant", content: received.trim() });
        addAssistantActions(answer);
      } else history.pop();
    } else {
      answer.querySelector("p").textContent = error.message || "Could not reach HIRA AI. Please try again.";
      history.pop();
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
