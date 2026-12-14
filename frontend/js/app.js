const status = document.querySelector("#api-status");
const form = document.querySelector("#chat-form");
const promptInput = document.querySelector("#prompt");
const sendButton = document.querySelector("#send-button");
const messagesEl = document.querySelector("#messages");
const chatNote = document.querySelector("#chat-note");
const modelSelect = document.querySelector("#model-select");
let selectedProviderId = "";
let selectedModelId = "";
let availableProviderModels = [];
let selectedChatFileIds = [];
let lastTurnFileIds = [];
let selectedChatImages = [];
let lastTurnImageAttachments = [];
const attachButton = document.querySelector("#attach-files");
const attachmentPicker = document.querySelector("#chat-attachment-picker");
const attachmentSelect = document.querySelector("#chat-file-select");
const attachmentStatus = document.querySelector("#chat-attachment-status");
const imageAttachButton = document.querySelector("#attach-images");
const imageSelect = document.querySelector("#chat-image-select");
const imagePreview = document.querySelector("#chat-image-preview");
const MAX_CHAT_IMAGE_BYTES = 500 * 1024;
let selectedModelSupportsVision = false;

const shareButton = document.querySelector("#share-button");

function updateShareButton() {
  if (shareButton) shareButton.disabled = !history.some((item) => item.role === "user");
}

function buildConversationShareText() {
  const lines = history
    .filter((item) => ["user", "assistant"].includes(item.role) && typeof item.content === "string")
    .map((item) => (item.role === "user" ? "You" : "HIRA AI") + ":\n" + item.content.trim());
  return lines.join("\n\n");
}

async function shareConversation() {
  const conversationText = buildConversationShareText();
  if (!conversationText) return;
  const shareData = { title: "HIRA AI conversation", text: conversationText };
  try {
    if (navigator.share && (!navigator.canShare || navigator.canShare(shareData))) {
      await navigator.share(shareData);
      chatNote.textContent = "Conversation shared.";
      return;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(conversationText);
      chatNote.textContent = "Conversation copied. You can paste it anywhere.";
      return;
    }
    chatNote.textContent = "Sharing is not supported by this browser.";
  } catch (error) {
    if (error?.name === "AbortError") return;
    chatNote.textContent = "Could not share this conversation. Try copying the messages manually.";
  }
}

shareButton?.addEventListener("click", shareConversation);


const THEME_STORAGE_KEY = "hira-ai-theme-v1";
const themeToggle = document.querySelector("#theme-toggle");
const themeColorMeta = document.querySelector('meta[name="theme-color"]');

function applyTheme(theme) {
  const selected = theme === "light" ? "light" : "dark";
  document.body.dataset.theme = selected;
  if (themeColorMeta) themeColorMeta.content = selected === "light" ? "#f7f7f8" : "#212121";
  if (themeToggle) {
    const lightMode = selected === "light";
    themeToggle.textContent = lightMode ? "☾" : "☼";
    themeToggle.title = lightMode ? "Switch to dark mode" : "Switch to light mode";
    themeToggle.setAttribute("aria-label", themeToggle.title);
    themeToggle.setAttribute("aria-pressed", String(lightMode));
  }
}

let currentTheme = "dark";
try {
  currentTheme = localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
} catch { /* Use dark mode when storage is unavailable. */ }
applyTheme(currentTheme);

themeToggle?.addEventListener("click", () => {
  currentTheme = currentTheme === "dark" ? "light" : "dark";
  applyTheme(currentTheme);
  if (settingsTheme) settingsTheme.value = currentTheme;
  try { localStorage.setItem(THEME_STORAGE_KEY, currentTheme); } catch { /* Theme still changes for this page. */ }
});



const SETTINGS_STORAGE_KEY = "hira-ai-settings-v1";
const settingsOpen = document.querySelector("#settings-open");
const settingsOverlay = document.querySelector("#settings-overlay");
const settingsClose = document.querySelector("#settings-close");
const settingsTheme = document.querySelector("#settings-theme");
const enterToSendToggle = document.querySelector("#enter-to-send");
const clearHistoryButton = document.querySelector("#clear-history");
let enterToSend = true;

try {
  const preferences = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || "{}");
  enterToSend = preferences.enterToSend !== false;
} catch { /* Keep default preferences. */ }

if (settingsTheme) settingsTheme.value = currentTheme;
if (enterToSendToggle) enterToSendToggle.checked = enterToSend;

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ enterToSend }));
  } catch {
    chatNote.textContent = "Settings could not be saved in this browser.";
  }
}

function openSettings() {
  if (!settingsOverlay) return;
  settingsOverlay.hidden = false;
  settingsClose?.focus();
}

function closeSettings() {
  if (!settingsOverlay) return;
  settingsOverlay.hidden = true;
  settingsOpen?.focus();
}

function trapSettingsFocus(event) {
  if (event.key !== "Tab" || !settingsOverlay || settingsOverlay.hidden) return;
  const focusable = [...settingsOverlay.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')];
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
settingsOverlay?.addEventListener("keydown", trapSettingsFocus);

settingsOpen?.addEventListener("click", openSettings);
settingsClose?.addEventListener("click", closeSettings);
settingsOverlay?.addEventListener("click", (event) => {
  if (event.target === settingsOverlay) closeSettings();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && settingsOverlay && !settingsOverlay.hidden) {
    closeSettings();
    return;
  }
  if (event.key === "Escape") closeSidebar();
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "o") {
    event.preventDefault();
    startNewChat();
    closeSidebar();
  }
  if ((event.ctrlKey || event.metaKey) && event.key === ",") {
    event.preventDefault();
    openSettings();
  }
  if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey &&
      !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName) &&
      !document.activeElement?.isContentEditable) {
    event.preventDefault();
    promptInput.focus();
  }
});
settingsTheme?.addEventListener("change", () => {
  currentTheme = settingsTheme.value === "light" ? "light" : "dark";
  applyTheme(currentTheme);
  try { localStorage.setItem(THEME_STORAGE_KEY, currentTheme); } catch {
    chatNote.textContent = "Theme changed for this page, but could not be saved.";
  }
});
enterToSendToggle?.addEventListener("change", () => {
  enterToSend = enterToSendToggle.checked;
  saveSettings();
});
clearHistoryButton?.addEventListener("click", () => {
  if (!window.confirm("Clear all HIRA AI chats saved in this browser? This cannot be undone.")) return;
  savedConversations = [];
  try { localStorage.removeItem(CHAT_STORAGE_KEY); } catch {}
  startNewChat();
  renderRecentChats();
  chatNote.textContent = "Local chat history cleared.";
  closeSettings();
});


const history = [];
let isSending = false;
let activeController = null;
let activeReader = null;
let generationId = 0;
let lastUserPrompt = "";
let currentConversationId = null;
const recentChatsEl = document.querySelector("#recent-chats");
const chatSearchInput = document.querySelector("#chat-search");
const loadMoreChatsButton = document.querySelector("#load-more-chats");
const loadOlderMessagesButton = document.querySelector("#load-older-messages");
let cloudSearchSequence = 0;
let cloudHasMore = false;
let cloudLoadingMore = false;
let hasOlderMessages = false;
let olderMessagesLoading = false;
let conversationLoadSequence = 0;
const CHAT_STORAGE_KEY = "hira-ai-conversations-v1";

function readSavedConversations() {
  try {
    const saved = JSON.parse(localStorage.getItem(CHAT_STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((chat) => chat && typeof chat.id === "string" && Array.isArray(chat.messages)) : [];
  } catch { return []; }
}
let savedConversations = readSavedConversations();

let signedInUser = null;
let authSessionSequence = 0;
let cloudConversations = [];
let cloudHistoryEnabled = false;

async function cloudRequest(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "Cloud history request failed.");
    error.status = response.status;
    throw error;
  }
  return data;
}

async function refreshCloudConversations(search = "", append = false) {
  if (!signedInUser || (append && (cloudLoadingMore || !cloudHasMore))) return;
  const sequence = ++cloudSearchSequence;
  const sessionSequence = authSessionSequence;
  const offset = append ? cloudConversations.length : 0;
  if (append) cloudLoadingMore = true;
  else cloudLoadingMore = false;
  try {
    const query = new URLSearchParams({ limit: "50", offset: String(offset) });
    if (search.trim()) query.set("q", search.trim());
    const data = await cloudRequest("/api/conversations?" + query.toString());
    if (sequence !== cloudSearchSequence || sessionSequence !== authSessionSequence || !signedInUser) return;
    const page = Array.isArray(data.conversations) ? data.conversations : [];
    cloudConversations = append ? [...cloudConversations, ...page] : page;
    cloudHasMore = Boolean(data.hasMore);
    cloudHistoryEnabled = true;
    renderRecentChats();
  } catch (error) {
    if (sequence !== cloudSearchSequence || sessionSequence !== authSessionSequence) return;
    cloudHistoryEnabled = false;
    cloudHasMore = false;
    chatNote.textContent = error.status === 503
      ? "Account is signed in, but cloud history needs PostgreSQL setup."
      : error.status === 401
        ? "Your session expired. Sign in again to sync chat history."
        : "Cloud history is temporarily unavailable. This chat can still continue.";
    renderRecentChats();
  } finally {
    if (sequence === cloudSearchSequence && sessionSequence === authSessionSequence) cloudLoadingMore = false;
  }
}

async function ensureCloudConversation(conversationId, firstPrompt, sessionSequence = authSessionSequence) {
  if (!signedInUser) return null;
  if (conversationId && cloudHistoryEnabled) return conversationId;
  const titlePrompt = firstPrompt || "New conversation";
  const data = await cloudRequest("/api/conversations", {
    method: "POST",
    body: JSON.stringify({ title: titlePrompt.replace(/\\s+/g, " ").trim().slice(0, 42) || "New conversation" })
  });
  const createdId = data.conversation.id;
  if (sessionSequence !== authSessionSequence || !signedInUser) return createdId;
  cloudConversations.unshift(data.conversation);
  cloudConversations = cloudConversations.slice(0, 50);
  cloudHistoryEnabled = true;
  renderRecentChats();
  return createdId;
}

async function saveCloudMessage(role, content, {
  conversationId = currentConversationId,
  firstPrompt = history.find((item) => item.role === "user")?.content,
  requestId = generationId,
  sessionSequence = authSessionSequence
} = {}) {
  if (!signedInUser || !content?.trim()) return;
  const id = await ensureCloudConversation(conversationId, firstPrompt, sessionSequence);
  if (!id || sessionSequence !== authSessionSequence || !signedInUser) return;
  if (requestId === generationId && (!currentConversationId || currentConversationId === conversationId)) {
    currentConversationId = id;
  }
  const data = await cloudRequest("/api/conversations/" + encodeURIComponent(id) + "/messages", {
    method: "POST",
    body: JSON.stringify({ role, content: content.trim() })
  });
  if (sessionSequence !== authSessionSequence || !signedInUser) return data.message;
  const item = cloudConversations.find((chat) => chat.id === id);
  if (item) item.updated_at = new Date().toISOString();
  cloudConversations.sort((a, b) => new Date(b.updated_at || b.updatedAt || 0) - new Date(a.updated_at || a.updatedAt || 0));
  renderRecentChats();
  return data.message;
}

async function reviseCloudMessage(historyIndex, content) {
  if (!signedInUser || !currentConversationId) return null;
  const conversationId = currentConversationId;
  const sessionSequence = authSessionSequence;
  const loadSequence = conversationLoadSequence;
  const historyItem = history[historyIndex];
  const messageId = historyItem?.id;
  if (!messageId) return null;
  const data = await cloudRequest(
    "/api/conversations/" + encodeURIComponent(conversationId) + "/messages/" + encodeURIComponent(messageId),
    { method: "PATCH", body: JSON.stringify({ content }) }
  );
  if (sessionSequence !== authSessionSequence ||
      loadSequence !== conversationLoadSequence ||
      currentConversationId !== conversationId ||
      history[historyIndex] !== historyItem) return null;
  historyItem.id = data.message.id;
  return data.message;
}

document.addEventListener("hira-auth-changed", (event) => {
  authSessionSequence++;
  conversationLoadSequence++;
  olderMessagesLoading = false;
  hasOlderMessages = false;
  generationId++;
  activeReader?.cancel().catch(() => {});
  activeController?.abort();
  activeReader = null;
  activeController = null;
  setBusy(false);
  signedInUser = event.detail?.user || null;
  cloudConversations = [];
  cloudHistoryEnabled = false;
  currentConversationId = null;
  history.length = 0;
  messagesEl.replaceChildren();
  addMessage("assistant", signedInUser
    ? "Signed in. Your cloud conversations will appear here."
    : "New conversation started. What shall we build?");
  if (signedInUser) refreshCloudConversations();
  else renderRecentChats();
});


function persistCurrentConversation() {
  if (!currentConversationId || !history.some((item) => item.role === "user")) return;
  const firstPrompt = history.find((item) => item.role === "user")?.content || "New chat";
  const title = firstPrompt.replace(/\\s+/g, " ").trim().slice(0, 42) || "New chat";
  const record = { id: currentConversationId, title, messages: history.map((item) => ({ role: item.role, content: item.content })), updatedAt: Date.now() };
  savedConversations = [record, ...savedConversations.filter((chat) => chat.id !== currentConversationId)].slice(0, 30);
  try { localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(savedConversations)); } catch {
    chatNote.textContent = "This browser could not save chat history. Your current chat still works.";
  }
  renderRecentChats();
}

function renderRecentChats() {
  if (!recentChatsEl) return;
  recentChatsEl.replaceChildren();
  if (loadMoreChatsButton) {
    loadMoreChatsButton.hidden = !signedInUser || !cloudHasMore || !cloudHistoryEnabled;
    loadMoreChatsButton.disabled = cloudLoadingMore;
    loadMoreChatsButton.textContent = cloudLoadingMore ? "Loading…" : "Load older chats";
  }
  const term = chatSearchInput?.value.trim().toLowerCase() || "";
  const chats = signedInUser
    ? cloudConversations
    : savedConversations.filter((chat) => !term ||
        (chat.title || "").toLowerCase().includes(term) ||
        (chat.messages || []).some((message) => (message.content || "").toLowerCase().includes(term)));
  if (!chats.length) {
    const empty = document.createElement("p");
    empty.className = "recent-empty";
    empty.textContent = signedInUser
      ? (cloudHistoryEnabled ? "Your cloud chats will appear here." : "Cloud history is waiting for database setup.")
      : "Your recent chats will appear here.";
    recentChatsEl.append(empty);
    return;
  }
  chats.forEach((chat) => {
    const item = document.createElement("div"); item.className = "recent-chat-item";
    const open = document.createElement("button"); open.type = "button"; open.className = "recent-chat-open"; open.textContent = chat.title || "New chat"; open.title = chat.title || "New chat";
    open.addEventListener("click", () => loadConversation(chat.id));
    const rename = document.createElement("button"); rename.type = "button"; rename.className = "recent-chat-rename"; rename.textContent = "✎"; rename.title = "Rename conversation"; rename.setAttribute("aria-label", "Rename conversation");
    rename.addEventListener("click", () => renameConversation(chat.id));
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "recent-chat-delete"; remove.textContent = "×"; remove.setAttribute("aria-label", "Delete conversation");
    remove.addEventListener("click", () => deleteConversation(chat.id));
    item.append(open, rename, remove); recentChatsEl.append(item);
  });
}

async function loadConversation(id) {
  if (isSending) return;
  const sequence = ++conversationLoadSequence;
  olderMessagesLoading = false;
  if (signedInUser) {
    try {
      const data = await cloudRequest("/api/conversations/" + encodeURIComponent(id) + "/messages?limit=50");
      if (sequence !== conversationLoadSequence) return;
      currentConversationId = id;
      history.splice(0, history.length, ...(data.messages || [])
        .filter((item) => ["user", "assistant"].includes(item.role) && typeof item.content === "string")
        .map((item) => ({ id: item.id, role: item.role, content: item.content, created_at: item.created_at })));
      hasOlderMessages = Boolean(data.hasMore);
    } catch (error) {
      if (sequence !== conversationLoadSequence) return;
      chatNote.textContent = error.status === 503
        ? "Cloud history unavailable until PostgreSQL is configured."
        : "Could not load this cloud conversation. Please retry.";
      return;
    }
  } else {
    const chat = savedConversations.find((item) => item.id === id);
    if (!chat) return;
    currentConversationId = chat.id;
    history.splice(0, history.length, ...chat.messages.filter((item) => ["user", "assistant"].includes(item.role) && typeof item.content === "string"));
    hasOlderMessages = false;
  }
  lastUserPrompt = [...history].reverse().find((item) => item.role === "user")?.content || "";
  renderHistoryMessages();
  updateShareButton();
  closeSidebar();
}

function renderHistoryMessages() {
  messagesEl.replaceChildren();
  history.forEach((item, index) => {
    const article = addMessage(item.role, item.content);
    if (item.role === "user") { article.dataset.historyIndex = String(index); addUserActions(article, index); }
    else {
      const previousUser = [...history.slice(0, index)].reverse().find((entry) => entry.role === "user");
      addAssistantActions(article, previousUser?.content || "");
    }
  });
  if (loadOlderMessagesButton) {
    loadOlderMessagesButton.hidden = !signedInUser || !hasOlderMessages || !currentConversationId;
    loadOlderMessagesButton.disabled = olderMessagesLoading;
    loadOlderMessagesButton.textContent = olderMessagesLoading ? "Loading…" : "↑ Load older messages";
  }
}

async function loadOlderMessages() {
  if (!signedInUser || !currentConversationId || !hasOlderMessages || olderMessagesLoading || !history.length) return;
  const conversationId = currentConversationId;
  const sequence = conversationLoadSequence;
  const first = history[0];
  if (!first.created_at || !first.id) return;
  olderMessagesLoading = true;
  renderHistoryMessages();
  const previousHeight = messagesEl.scrollHeight;
  const previousTop = messagesEl.scrollTop;
  try {
    const query = new URLSearchParams({
      limit: "50",
      before: first.created_at,
      beforeId: first.id
    });
    const data = await cloudRequest("/api/conversations/" + encodeURIComponent(conversationId) + "/messages?" + query.toString());
    if (sequence !== conversationLoadSequence || currentConversationId !== conversationId) return;
    const older = (data.messages || [])
      .filter((item) => ["user", "assistant"].includes(item.role) && typeof item.content === "string")
      .map((item) => ({ id: item.id, role: item.role, content: item.content, created_at: item.created_at }));
    history.unshift(...older);
    hasOlderMessages = Boolean(data.hasMore);
    renderHistoryMessages();
    messagesEl.scrollTop = messagesEl.scrollHeight - previousHeight + previousTop;
  } catch {
    if (sequence === conversationLoadSequence && currentConversationId === conversationId) {
      chatNote.textContent = "Could not load older messages. Please retry.";
    }
  } finally {
    if (sequence === conversationLoadSequence && currentConversationId === conversationId) {
      olderMessagesLoading = false;
      renderHistoryMessages();
    }
  }
}

async function renameConversation(id) {
  const sessionSequence = authSessionSequence;
  const cloudMode = Boolean(signedInUser);
  const chats = cloudMode ? cloudConversations : savedConversations;
  const chat = chats.find((item) => item.id === id);
  if (!chat) return;
  const nextTitle = window.prompt("Rename conversation", chat.title || "New chat");
  if (nextTitle === null) return;
  const title = nextTitle.trim();
  if (!title || title.length > 160) {
    chatNote.textContent = "Title must be between 1 and 160 characters.";
    return;
  }
  if (cloudMode) {
    try {
      const data = await cloudRequest("/api/conversations/" + encodeURIComponent(id), {
        method: "PATCH", body: JSON.stringify({ title })
      });
      if (sessionSequence !== authSessionSequence || !signedInUser || !cloudConversations.includes(chat)) return;
      Object.assign(chat, data.conversation);
    } catch {
      if (sessionSequence === authSessionSequence && signedInUser) {
        chatNote.textContent = "Could not rename this cloud conversation.";
      }
      return;
    }
  } else {
    if (sessionSequence !== authSessionSequence || signedInUser || !savedConversations.includes(chat)) return;
    chat.title = title;
    try { localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(savedConversations)); }
    catch { chatNote.textContent = "The renamed chat could not be saved in this browser."; }
  }
  if (sessionSequence === authSessionSequence) renderRecentChats();
}

async function deleteConversation(id) {
  const sessionSequence = authSessionSequence;
  if (signedInUser) {
    if (!window.confirm("Delete this cloud conversation permanently?")) return;
    try {
      await cloudRequest("/api/conversations/" + encodeURIComponent(id), { method: "DELETE" });
      if (sessionSequence !== authSessionSequence || !signedInUser) return;
      cloudConversations = cloudConversations.filter((chat) => chat.id !== id);
      if (currentConversationId === id) startNewChat();
      renderRecentChats();
    } catch {
      if (sessionSequence === authSessionSequence && signedInUser) {
        chatNote.textContent = "Could not delete the cloud conversation.";
      }
    }
    return;
  }
  savedConversations = savedConversations.filter((chat) => chat.id !== id);
  try { localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(savedConversations)); } catch {}
  if (currentConversationId === id) startNewChat();
  if (sessionSequence === authSessionSequence && !signedInUser) renderRecentChats();
}

function appendInlineMarkdown(parent, source) {
  const tokenPattern = /(\`[^\`]+\`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\n]+\*|_[^_\n]+_|\[SOURCE \d+\]|\[[^\]]+\]\([^)]+\))/gi;
  let cursor = 0;
  for (const match of source.matchAll(tokenPattern)) {
    const index = match.index ?? 0;
    if (index > cursor) parent.append(document.createTextNode(source.slice(cursor, index)));
    const token = match[0];
    let node;
    if (token.startsWith("`")) {
      node = document.createElement("code");
      node.textContent = token.slice(1, -1);
    } else if (token.startsWith("**") || token.startsWith("__")) {
      node = document.createElement("strong");
      node.textContent = token.slice(2, -2);
    } else if (token.startsWith("~~")) {
      node = document.createElement("del");
      node.textContent = token.slice(2, -2);
    } else if (token.startsWith("*") || token.startsWith("_")) {
      node = document.createElement("em");
      node.textContent = token.slice(1, -1);
    } else if (/^\[SOURCE \d+\]$/i.test(token)) {
      node = document.createElement("span");
      node.className = "source-citation";
      node.textContent = token;
      node.setAttribute("role", "note");
      node.title = "Reference to a passage in an attached document";
    } else {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const label = linkMatch?.[1] || token;
      const rawUrl = linkMatch?.[2] || "";
      let safeUrl = "";
      try {
        const parsed = new URL(rawUrl, window.location.origin);
        if (["http:", "https:", "mailto:"].includes(parsed.protocol)) safeUrl = parsed.href;
      } catch { /* Invalid links remain plain text. */ }
      if (safeUrl) {
        node = document.createElement("a");
        node.href = safeUrl;
        node.target = "_blank";
        node.rel = "noopener noreferrer";
        node.textContent = label;
      } else {
        node = document.createTextNode(token);
      }
    }
    parent.append(node);
    cursor = index + token.length;
  }
  if (cursor < source.length) parent.append(document.createTextNode(source.slice(cursor)));
}

function renderMarkdown(container, source) {
  container.replaceChildren();
  const lines = String(source).replace(/\r\n?/g, "\n").split("\n");
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }

    if (line.trim().startsWith("```")) {
      const language = line.trim().slice(3).trim().split(/\s+/)[0];
      const codeLines = [];
      index++;
      while (index < lines.length && !lines[index].trim().startsWith("```")) codeLines.push(lines[index++]);
      if (index < lines.length) index++;
      const wrapper = document.createElement("div");
      wrapper.className = "code-block";
      const toolbar = document.createElement("div");
      toolbar.className = "code-toolbar";
      const languageLabel = document.createElement("span");
      languageLabel.className = "code-language";
      languageLabel.textContent = language || "code";
      const copyCodeButton = document.createElement("button");
      copyCodeButton.type = "button";
      copyCodeButton.className = "copy-code-button";
      copyCodeButton.textContent = "Copy code";
      const pre = document.createElement("pre");
      const code = document.createElement("code");
      if (language && /^[a-z0-9_+-]{1,24}$/i.test(language)) {
        code.dataset.language = language.toLowerCase();
        code.classList.add("language-" + language.toLowerCase());
      }
      code.textContent = codeLines.join("\n");
      copyCodeButton.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(code.textContent);
          copyCodeButton.textContent = "Copied";
          window.setTimeout(() => { copyCodeButton.textContent = "Copy code"; }, 1400);
        } catch {
          copyCodeButton.textContent = "Copy unavailable";
        }
      });
      toolbar.append(languageLabel, copyCodeButton);
      pre.append(code);
      wrapper.append(toolbar, pre);
      container.append(wrapper);
      if (window.hljs) {
        try { window.hljs.highlightElement(code); } catch { /* Keep readable plain code if highlighting fails. */ }
      }
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const element = document.createElement("h" + heading[1].length);
      appendInlineMarkdown(element, heading[2]);
      container.append(element);
      index++;
      continue;
    }

    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      container.append(document.createElement("hr"));
      index++;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quote = document.createElement("blockquote");
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        const p = document.createElement("p");
        appendInlineMarkdown(p, lines[index++].replace(/^\s*>\s?/, ""));
        quote.append(p);
      }
      container.append(quote);
      continue;
    }

    const listMatch = line.match(/^\s*([-*+] |\d+\. )(.*)$/);
    if (listMatch) {
      const ordered = /^\s*\d+\. /.test(line);
      const list = document.createElement(ordered ? "ol" : "ul");
      while (index < lines.length) {
        const itemMatch = lines[index].match(/^\s*(?:[-*+] |\d+\. )(.*)$/);
        if (!itemMatch) break;
        const item = document.createElement("li");
        appendInlineMarkdown(item, itemMatch[1]);
        list.append(item);
        index++;
      }
      container.append(list);
      continue;
    }

    const paragraphLines = [];
    while (index < lines.length && lines[index].trim() &&
      !/^\s*```/.test(lines[index]) &&
      !/^#{1,6}\s+/.test(lines[index]) &&
      !/^\s*>/.test(lines[index]) &&
      !/^\s*(?:[-*+] |\d+\. )/.test(lines[index]) &&
      !/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(lines[index])) {
      paragraphLines.push(lines[index++]);
    }
    const paragraph = document.createElement("p");
    paragraphLines.forEach((part, partIndex) => {
      if (partIndex) paragraph.append(document.createElement("br"));
      appendInlineMarkdown(paragraph, part);
    });
    container.append(paragraph);
  }
}

function addSourceCards(article, sources) {
  if (!Array.isArray(sources) || !sources.length) return;
  const section = document.createElement("section");
  section.className = "source-cards";
  section.setAttribute("aria-label", "Sources used for this answer");
  const heading = document.createElement("div");
  heading.className = "source-cards-heading";
  heading.textContent = "Sources · " + sources.length;
  section.append(heading);
  sources.forEach((source) => {
    if (!source || !Number.isInteger(source.id) || typeof source.fileName !== "string") return;
    const card = document.createElement("details");
    card.className = "source-card";
    const title = document.createElement("summary");
    title.textContent = "[SOURCE " + source.id + "] " + source.fileName;
    const meta = document.createElement("small");
    meta.textContent = source.chunkIndex ? "Chunk " + source.chunkIndex : "Extracted document";
    const preview = document.createElement("p");
    preview.textContent = typeof source.preview === "string" ? source.preview : "";
    card.append(title, meta, preview);
    if (typeof source.fileId === "string" && /^[0-9a-f-]{36}$/i.test(source.fileId)) {
      const openButton = document.createElement("button");
      openButton.type = "button";
      openButton.className = "source-open-button";
      openButton.textContent = "Open full document";
      const fullText = document.createElement("pre");
      fullText.className = "source-full-document";
      fullText.hidden = true;
      let offset = 0;
      let loading = false;
      const loadNext = async () => {
        if (loading) return;
        loading = true;
        openButton.disabled = true;
        openButton.textContent = "Loading document…";
        try {
          const response = await fetch("/api/files/" + encodeURIComponent(source.fileId) + "/preview?offset=" + offset + "&limit=12000", { credentials: "same-origin", cache: "no-store" });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error || "Document preview unavailable.");
          if (offset === 0) fullText.textContent = "";
          fullText.textContent += data.preview.text || "";
          offset += (data.preview.text || "").length;
          fullText.hidden = false;
          openButton.textContent = data.preview.hasMore ? "Load next section" : "Document fully loaded";
          openButton.disabled = !data.preview.hasMore;
        } catch (error) {
          openButton.textContent = error.message || "Could not open document";
          openButton.disabled = false;
        } finally {
          loading = false;
        }
      };
      openButton.addEventListener("click", loadNext);
      card.append(openButton, fullText);
    }
    section.append(card);
  });
  if (section.children.length > 1) article.append(section);
}

function addProviderMetadata(article, metadata) {
  if (!metadata || typeof metadata.providerId !== "string" || typeof metadata.model !== "string") return;
  const label = document.createElement("small");
  label.className = "provider-metadata";
  label.textContent = "Provider: " + metadata.providerId + " · Model: " + metadata.model;
  label.setAttribute("aria-label", "Actual AI provider and model used");
  article.append(label);
}

function addMessage(role, content) {
  const article = document.createElement("article");
  article.className = `message ${role === "user" ? "user-message" : "assistant-message"}`;
  const label = document.createElement("div");
  label.className = "message-label";
  label.textContent = role === "user" ? "YOU" : "HIRA AI";
  const body = document.createElement("div");
  body.className = "message-content";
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

    const body = article.querySelector(".message-content");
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
    saveButton.addEventListener("click", async () => {
      const updatedPrompt = textarea.value.trim();
      if (!updatedPrompt || isSending) {
        textarea.focus();
        return;
      }
      saveButton.disabled = true;
      try {
        if (signedInUser && history[historyIndex]?.id) {
          const revisedMessage = await reviseCloudMessage(historyIndex, updatedPrompt);
          if (!revisedMessage) return;
        }
      } catch {
        chatNote.textContent = "Cloud edit could not be saved. The edited prompt will still be sent in this session.";
      }
      history[historyIndex].content = updatedPrompt;
      history.splice(historyIndex + 1);
      if (!signedInUser) persistCurrentConversation();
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
    const text = article.querySelector(".message-content")?.innerText || "";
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
  regenerateButton.addEventListener("click", async () => {
    if (isSending || !promptForThisAnswer) return;
    const answerIndex = Array.from(messagesEl.children).indexOf(article);
    const userArticle = messagesEl.children[answerIndex - 1];
    const historyIndex = userArticle?.dataset.historyIndex;
    if (historyIndex === undefined) return;
    if (signedInUser && history[Number(historyIndex)]?.id) {
      try {
        const revisedMessage = await reviseCloudMessage(Number(historyIndex), history[Number(historyIndex)].content);
        if (!revisedMessage) return;
      }
      catch { chatNote.textContent = "Cloud history could not prepare this regeneration."; return; }
    }
    history.splice(Number(historyIndex) + 1);
    if (!signedInUser) persistCurrentConversation();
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

function friendlyError(error) {
  const statusCode = Number(error?.status || 0);
  if (statusCode === 429) return "Too many requests right now. Please wait a moment and retry.";
  if (statusCode === 503) return error?.message || "AI service is temporarily unavailable. Please try again shortly.";
  if (statusCode === 401 || statusCode === 403) return "The AI provider rejected the request. Check the server-side provider configuration.";
  if (statusCode === 400) return "HIRA AI could not process this request. Please review the message and retry.";
  if (statusCode >= 500) return "HIRA AI is temporarily unavailable. Please try again shortly.";
  if (error?.name === "TypeError" || /network|fetch failed|failed to fetch/i.test(error?.message || "")) return "Network connection problem. Check your internet connection and retry.";
  if (/streaming is not supported/i.test(error?.message || "")) return "This connection does not support streaming. Please retry or use another connection.";
  return "Something went wrong while generating the response. Please retry.";
}

function addRetryAction(article, promptForThisAnswer, historyIndex) {
  const actions = document.createElement("div");
  actions.className = "message-actions";
  const retryButton = document.createElement("button");
  retryButton.type = "button";
  retryButton.className = "retry-button";
  retryButton.textContent = "Retry";
  retryButton.addEventListener("click", async () => {
    if (isSending || !promptForThisAnswer) return;
    if (!Number.isInteger(historyIndex) || historyIndex < 0 ||
        history[historyIndex]?.role !== "user" || history[historyIndex]?.content !== promptForThisAnswer) return;
    if (signedInUser && history[historyIndex]?.id) {
      try {
        const revisedMessage = await reviseCloudMessage(historyIndex, history[historyIndex].content);
        if (!revisedMessage) return;
      }
      catch { chatNote.textContent = "Cloud history could not prepare this retry."; return; }
    }
    history.splice(historyIndex + 1);
    if (!signedInUser) persistCurrentConversation();
    article.remove();
    sendMessage(promptForThisAnswer, { retry: true });
  });
  actions.append(retryButton);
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

function renderSelectedChatImages() {
  if (!imagePreview) return;
  imagePreview.replaceChildren();
  imagePreview.hidden = selectedChatImages.length === 0;
  for (const [index, image] of selectedChatImages.entries()) {
    const item = document.createElement("div"); item.className = "chat-image-preview-item";
    const preview = document.createElement("img"); preview.src = image.previewUrl; preview.alt = image.name || "Selected image";
    const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "×";
    remove.setAttribute("aria-label", "Remove " + (image.name || "image"));
    remove.addEventListener("click", () => {
      URL.revokeObjectURL(image.previewUrl);
      selectedChatImages.splice(index, 1);
      renderSelectedChatImages();
    });
    item.append(preview, remove); imagePreview.append(item);
  }
}
imageAttachButton?.addEventListener("click", () => {
  if (!signedInUser) {
    chatNote.textContent = "Sign in before attaching private images.";
    return;
  }
  imageSelect?.click();
});
imageSelect?.addEventListener("change", async () => {
  const incoming = [...(imageSelect.files || [])];
  imageSelect.value = "";
  if (selectedChatImages.length + incoming.length > 3) {
    chatNote.textContent = "You can attach up to 3 images per message.";
    return;
  }
  const currentBytes = selectedChatImages.reduce((sum, image) => sum + image.size, 0);
  const incomingBytes = incoming.reduce((sum, file) => sum + file.size, 0);
  if (currentBytes + incomingBytes > MAX_CHAT_IMAGE_BYTES) {
    chatNote.textContent = "All attached images together must be no larger than 500 KB.";
    return;
  }
  for (const file of incoming) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      chatNote.textContent = "Choose JPEG, PNG, or WebP images only.";
      continue;
    }
    if (!file.size || file.size > MAX_CHAT_IMAGE_BYTES) {
      chatNote.textContent = "Each image must be within the 500 KB total limit.";
      continue;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      selectedChatImages.push({
        name: file.name,
        size: file.size,
        mimeType: file.type,
        data: btoa(binary),
        previewUrl: URL.createObjectURL(file)
      });
    } catch {
      chatNote.textContent = "Could not read " + file.name + ".";
    }
  }
  renderSelectedChatImages();
  if (selectedChatImages.length) chatNote.textContent = selectedChatImages.length + " image(s) ready for your next message.";
});

function appendImagePreviews(article, images) {
  if (!images?.length) return;
  const group = document.createElement("div"); group.className = "message-image-attachments";
  for (const image of images) {
    const preview = document.createElement("img");
    preview.alt = image.name || "Attached image";
    preview.src = image.previewUrl || ("data:" + image.mimeType + ";base64," + image.data);
    group.append(preview);
  }
  article.querySelector(".message-content")?.append(group);
}

async function sendMessage(content, { retry = false } = {}) {
  if (!content || isSending) return;
  let userHistoryIndex = retry && history.at(-1)?.role === "user" ? history.length - 1 : -1;
  const pendingImages = retry ? lastTurnImageAttachments : selectedChatImages;
  if (pendingImages.length && !selectedModelSupportsVision) {
    chatNote.textContent = "The selected model is text-only. Choose a model marked Images to analyze attachments.";
    return;
  }
  if (!retry) { lastTurnFileIds = [...selectedChatFileIds]; lastTurnImageAttachments = selectedChatImages.map(({ name, mimeType, data, size, previewUrl }) => ({ name, mimeType, data, size, previewUrl })); }
  const requestId = ++generationId;
  if (!retry) {
    lastUserPrompt = content;
    const historyIndex = history.length;
    userHistoryIndex = historyIndex;
    if (!currentConversationId && !signedInUser) currentConversationId = (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);
    history.push({ role: "user", content });
    updateShareButton();
    if (signedInUser) {
      try {
        const savedMessage = await saveCloudMessage("user", content, {
          conversationId: currentConversationId,
          firstPrompt: content,
          requestId
        });
        if (requestId === generationId && savedMessage && history[historyIndex]?.content === content) {
          history[historyIndex].id = savedMessage.id;
        }
      }
      catch (error) {
        if (requestId === generationId) {
          chatNote.textContent = error.status === 503
            ? "Cloud history could not save: PostgreSQL is not configured. AI chat can still continue."
            : "Cloud history save failed. Your current chat can still continue.";
        }
      }
    } else {
      persistCurrentConversation();
    }
    if (requestId !== generationId) return;
    const userArticle = addMessage("user", content);
    appendImagePreviews(userArticle, lastTurnImageAttachments);
    userArticle.dataset.historyIndex = String(historyIndex);
    addUserActions(userArticle, historyIndex);
  }
  setBusy(true);
  activeController = new AbortController();
  const answer = addMessage("assistant", "");
  let received = "";
  let responseSources = [];
  let responseMetadata = null;
  try {
    const response = await fetch("/api/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history, providerId: selectedProviderId || undefined, model: selectedModelId || undefined, useAccountCredential: document.querySelector("#use-account-provider")?.checked === true, useMemory: document.querySelector("#memory-enabled")?.checked === true, memoryProject: document.querySelector("#memory-project-context")?.value || null, fileIds: lastTurnFileIds.length ? lastTurnFileIds : undefined, imageAttachments: lastTurnImageAttachments.length ? lastTurnImageAttachments.map(({ mimeType, data }) => ({ mimeType, data })) : undefined }),
      signal: activeController.signal
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const requestError = new Error(data.error || "Request failed");
      requestError.status = response.status;
      throw requestError;
    }
    if (!response.body) throw new Error("Streaming is not supported by this connection.");
    const reader = response.body.getReader();
    activeReader = reader;
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (requestId !== generationId) {
        await reader.cancel().catch(() => {});
        return;
      }
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const data = JSON.parse(line);
        if (data.error) throw new Error(data.error);
        if (Array.isArray(data.sources)) responseSources = data.sources;
        if (data.done === true) responseMetadata = data;
        if (data.delta) {
          received += data.delta;
          answer.querySelector(".message-content").textContent = received;
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
      }
    }
    if (requestId !== generationId) return;
    buffer += decoder.decode();
    if (buffer.trim()) {
      const data = JSON.parse(buffer);
      if (data.error) throw new Error(data.error);
      if (Array.isArray(data.sources)) responseSources = data.sources;
      if (data.done === true) responseMetadata = data;
      if (data.delta) received += data.delta;
    }
    if (received) renderMarkdown(answer.querySelector(".message-content"), received);
    else answer.querySelector(".message-content").textContent = "Generation stopped.";
    addSourceCards(answer, responseSources);
    addProviderMetadata(answer, responseMetadata);
    if (received.trim()) {
      const assistantHistoryIndex = history.length;
      history.push({ role: "assistant", content: received.trim() });
      if (signedInUser) {
        try {
          const savedMessage = await saveCloudMessage("assistant", received.trim());
          if (requestId === generationId && savedMessage && history[assistantHistoryIndex]?.content === received.trim()) {
            history[assistantHistoryIndex].id = savedMessage.id;
          }
        }
        catch {
          if (requestId === generationId) chatNote.textContent = "AI reply is ready, but cloud history could not save it.";
        }
      } else {
        persistCurrentConversation();
      }
      if (requestId !== generationId) return;
      addAssistantActions(answer, lastUserPrompt || content);
      selectedChatImages.forEach((image) => URL.revokeObjectURL(image.previewUrl)); selectedChatImages = []; renderSelectedChatImages();
    } else {
      answer.remove();
    }
  } catch (error) {
    if (requestId !== generationId) return;
    if (error.name === "AbortError") {
      if (received) renderMarkdown(answer.querySelector(".message-content"), received);
      else answer.querySelector(".message-content").textContent = "Generation stopped.";
      addSourceCards(answer, responseSources);
      if (received.trim()) {
        const assistantHistoryIndex = history.length;
        history.push({ role: "assistant", content: received.trim() });
        if (signedInUser) {
          try {
            const savedMessage = await saveCloudMessage("assistant", received.trim());
            if (requestId === generationId && savedMessage && history[assistantHistoryIndex]?.content === received.trim()) {
              history[assistantHistoryIndex].id = savedMessage.id;
            }
          }
          catch {
            if (requestId === generationId) chatNote.textContent = "AI reply is ready, but cloud history could not save it.";
          }
        } else {
          persistCurrentConversation();
        }
        if (requestId !== generationId) return;
        addAssistantActions(answer, lastUserPrompt || content);
      } else {
        answer.remove();
      }
    } else {
      const body = answer.querySelector(".message-content");
      const notice = document.createElement("p");
      notice.className = "error-notice";
      notice.textContent = friendlyError(error);
      if (received.trim()) {
        renderMarkdown(body, received);
        body.append(notice);
      } else {
        body.replaceChildren(notice);
      }
      addRetryAction(answer, content, userHistoryIndex);
      // Keep the user prompt in history so Retry can resend the same turn.
    }
  } finally {
    if (requestId === generationId) {
      activeReader = null;
      activeController = null;
      setBusy(false);
      promptInput.focus();
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  }
}

async function loadChatAttachmentOptions() {
  if (!attachmentSelect) return;
  attachmentSelect.replaceChildren();
  try {
    const response = await fetch("/api/files", { credentials: "same-origin", cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Could not load private files.");
    const completed = (data.files || []).filter((file) => file.extraction_status === "completed");
    if (!completed.length) {
      const option = document.createElement("option");
      option.textContent = "No extracted files available";
      option.disabled = true;
      attachmentSelect.append(option);
    }
    for (const file of completed) {
      const option = document.createElement("option");
      option.value = file.id;
      option.textContent = file.original_name + " · " + Number(file.extracted_chars || 0).toLocaleString() + " chars";
      option.selected = selectedChatFileIds.includes(file.id);
      attachmentSelect.append(option);
    }
    attachmentStatus.textContent = completed.length
      ? "Select up to 3 extracted documents. Maximum combined text: 20,000 characters."
      : "Upload and extract a document in Account → My Files first.";
  } catch (error) {
    attachmentStatus.textContent = error.message || "Sign in and configure private file storage first.";
  }
}
attachButton?.addEventListener("click", async () => {
  if (!attachmentPicker) return;
  if (!signedInUser) {
    chatNote.textContent = "Sign in before attaching private documents.";
    return;
  }
  attachmentPicker.hidden = !attachmentPicker.hidden;
  attachButton.setAttribute("aria-expanded", String(!attachmentPicker.hidden));
  if (!attachmentPicker.hidden) await loadChatAttachmentOptions();
});
attachmentSelect?.addEventListener("change", () => {
  const chosen = [...attachmentSelect.selectedOptions].filter((option) => option.value);
  if (chosen.length > 3) {
    chosen.slice(3).forEach((option) => { option.selected = false; });
    attachmentStatus.textContent = "You can attach up to 3 documents per message.";
  }
  selectedChatFileIds = [...attachmentSelect.selectedOptions].map((option) => option.value).filter(Boolean).slice(0, 3);
  attachmentStatus.textContent = selectedChatFileIds.length
    ? selectedChatFileIds.length + " document(s) selected for the next message."
    : "No documents selected.";
});
document.addEventListener("hira-auth-changed", (event) => {
  if (!event.detail?.user) {
    selectedChatFileIds = [];
    lastTurnFileIds = [];
    selectedChatImages.forEach((image) => URL.revokeObjectURL(image.previewUrl));
    selectedChatImages = [];
    lastTurnImageAttachments = [];
    renderSelectedChatImages();
    if (attachmentPicker) attachmentPicker.hidden = true;
    attachButton?.setAttribute("aria-expanded", "false");
  }
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (isSending) {
    sendButton.disabled = true;
    activeReader?.cancel().catch(() => {});
    activeController?.abort();
    return;
  }
  const content = promptInput.value.trim();
  if (!content) return;
  promptInput.value = "";
  sendMessage(content);
});

function startNewChat() {
  conversationLoadSequence++;
  generationId++;
  hasOlderMessages = false;
  olderMessagesLoading = false;
  if (loadOlderMessagesButton) loadOlderMessagesButton.hidden = true;
  if (isSending) {
    activeReader?.cancel().catch(() => {});
    activeController?.abort();
  }
  activeReader = null;
  activeController = null;
  setBusy(false);
  history.length = 0;
  currentConversationId = null;
  lastUserPrompt = "";
  updateShareButton();
  messagesEl.replaceChildren();
  addMessage("assistant", "New conversation started. What shall we build?");
  promptInput.focus();
}

promptInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && enterToSend) {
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
loadMoreChatsButton?.addEventListener("click", () => refreshCloudConversations(chatSearchInput?.value || "", true));
loadOlderMessagesButton?.addEventListener("click", loadOlderMessages);
chatSearchInput?.addEventListener("input", () => {
  renderRecentChats();
  if (signedInUser) {
    clearTimeout(window.hiraChatSearchTimer);
    window.hiraChatSearchTimer = setTimeout(() => refreshCloudConversations(chatSearchInput.value), 250);
  }
});
chatSearchInput?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    chatSearchInput.value = "";
    renderRecentChats();
    if (signedInUser) refreshCloudConversations();
  }
});
renderRecentChats();
checkApi();



const compareModelsButton = document.querySelector("#compare-models");

async function compareAvailableModels() {
  if (document.querySelector("#use-account-provider")?.checked) {
    chatNote.textContent = "Model comparison abhi personal saved credentials support nahi karta. Account credential mode off karo."; 
    return;
  }
  const prompt = promptInput.value.trim();
  if (!prompt) {
    chatNote.textContent = "Comparison ke liye pehle message box mein prompt likho.";
    promptInput.focus();
    return;
  }
  const preferred = availableProviderModels.filter((item) => item.providerId === selectedProviderId && item.model === selectedModelId);
  const choices = [...preferred, ...availableProviderModels.filter((item) => !(item.providerId === selectedProviderId && item.model === selectedModelId))].slice(0, 3);
  if (choices.length < 2) {
    chatNote.textContent = "Comparison ke liye kam se kam 2 configured models chahiye.";
    return;
  }
  const loadSequence = conversationLoadSequence;
  const sessionSequence = authSessionSequence;
  compareModelsButton.disabled = true;
  compareModelsButton.textContent = "Comparing…";
  const panel = document.createElement("section");
  panel.className = "comparison-panel";
  panel.setAttribute("aria-label", "Model comparison results");
  const heading = document.createElement("h2");
  heading.textContent = "AI model comparison";
  const loading = document.createElement("p");
  loading.className = "comparison-loading";
  loading.textContent = "Same prompt · Comparing " + choices.length + " models…";
  panel.append(heading, loading);
  messagesEl.append(panel);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  const isCurrentComparison = () =>
    loadSequence === conversationLoadSequence &&
    sessionSequence === authSessionSequence &&
    messagesEl.contains(panel);
  try {
    const response = await fetch("/api/chat/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", content: prompt }],
        models: choices.map(({ providerId, model }) => ({ providerId, model }))
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!isCurrentComparison()) return;
    if (!response.ok) throw new Error(data.error || "Model comparison failed.");
    loading.remove();
    const grid = document.createElement("div");
    grid.className = "comparison-grid";
    for (const result of data.results || []) {
      const choice = choices.find((item) => item.providerId === result.providerId && item.model === result.model);
      const card = document.createElement("article");
      card.className = "comparison-card";
      const title = document.createElement("h3");
      title.textContent = choice ? choice.providerName + " · " + choice.modelName : result.providerId + " · " + result.model;
      const body = document.createElement("div");
      body.className = result.ok ? "comparison-answer" : "comparison-error";
      body.textContent = result.ok ? result.reply : (result.error || "This model could not respond.");
      card.append(title, body);
      grid.append(card);
    }
    panel.append(grid);
    const note = document.createElement("p");
    note.className = "comparison-note";
    note.textContent = "Comparison runs each selected model separately. Responses may differ in quality and speed.";
    panel.append(note);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    chatNote.textContent = "Model comparison complete.";
  } catch (error) {
    if (!isCurrentComparison()) return;
    loading.textContent = error.message || "Could not compare models.";
    loading.classList.add("comparison-error");
    chatNote.textContent = "Model comparison failed.";
  } finally {
    compareModelsButton.disabled = false;
    compareModelsButton.textContent = "Compare";
  }
}

compareModelsButton?.addEventListener("click", compareAvailableModels);

let providerModelsLoadSequence = 0;

async function loadProviderModels() {
  if (!modelSelect) return;
  const requestSequence = ++providerModelsLoadSequence;
  const requestSession = authSessionSequence;
  const usePersonalCredential = document.querySelector("#use-account-provider")?.checked === true;
  const modelsEndpoint = signedInUser ? "/api/models/account" : "/api/models";
  try {
    const response = await fetch(modelsEndpoint, { credentials: "same-origin", headers: { Accept: "application/json" } });
    const data = await response.json();
    if (requestSequence !== providerModelsLoadSequence || requestSession !== authSessionSequence) return;
    if (!response.ok) throw new Error(data.error || "Could not load models.");
    const providers = Array.isArray(data.providers) ? data.providers : [];
    const previousProviderId = selectedProviderId;
    const previousModelId = selectedModelId;
    // Model comparison uses server credentials; personal-key-only providers cannot be compared by /api/chat/compare.
    availableProviderModels = providers.filter((provider) => provider.configured === true).flatMap((provider) => (provider.models || []).map((model) => ({ providerId: provider.id, providerName: provider.name, model: model.id, modelName: model.name, visionSupported: model.visionSupported === true })));
    modelSelect.replaceChildren();
    for (const provider of providers) {
      const group = document.createElement("optgroup");
      const available = usePersonalCredential ? provider.accountConfigured === true : provider.configured === true;
      group.label = provider.name + (available ? (usePersonalCredential ? " · Personal key" : "") : " · Not configured");
      for (const model of provider.models || []) {
        const option = document.createElement("option");
        option.value = provider.id + "::" + model.id;
        option.textContent = model.name + (model.visionSupported === true ? " · Images" : " · Text only") + (available ? "" : " · unavailable");
        option.dataset.visionSupported = String(model.visionSupported === true);
        option.disabled = !available;
        option.dataset.providerId = provider.id;
        option.dataset.modelId = model.id;
        group.append(option);
      }
      modelSelect.append(group);
    }
    const readyOptions = [...modelSelect.options].filter((option) => !option.disabled);
    const selected = readyOptions.find((option) => option.dataset.providerId === previousProviderId && option.dataset.modelId === previousModelId);
    const nextOption = selected || readyOptions[0];
    if (nextOption) {
      nextOption.selected = true;
      selectedProviderId = nextOption.dataset.providerId;
      selectedModelId = nextOption.dataset.modelId;
      selectedModelSupportsVision = nextOption.dataset.visionSupported === "true";
      if (imageAttachButton) { imageAttachButton.disabled = !selectedModelSupportsVision; imageAttachButton.title = selectedModelSupportsVision ? "Attach images to this vision-capable model" : "Current model is text-only. Select a model marked Images."; }
      modelSelect.disabled = false;
    } else {
      selectedProviderId = "";
      selectedModelId = "";
      selectedModelSupportsVision = false;
      if (imageAttachButton) imageAttachButton.disabled = true;
      const option = document.createElement("option");
      option.textContent = usePersonalCredential ? "No personal provider credential saved" : "No provider configured";
      option.value = "";
      modelSelect.append(option);
      modelSelect.disabled = true;
    }
  } catch {
    if (requestSequence !== providerModelsLoadSequence || requestSession !== authSessionSequence) return;
    selectedProviderId = "";
    selectedModelId = "";
    selectedModelSupportsVision = false;
    if (imageAttachButton) imageAttachButton.disabled = true;
    modelSelect.innerHTML = '<option value="">Models unavailable</option>';
    modelSelect.disabled = true;
  }
}

document.addEventListener("hira-auth-changed", () => loadProviderModels());
document.querySelector("#use-account-provider")?.addEventListener("change", () => loadProviderModels());

modelSelect?.addEventListener("change", () => {
  const option = modelSelect.selectedOptions[0];
  if (!option?.dataset.providerId || !option?.dataset.modelId) return;
  selectedProviderId = option.dataset.providerId;
  selectedModelId = option.dataset.modelId;
  selectedModelSupportsVision = option.dataset.visionSupported === "true";
  if (imageAttachButton) { imageAttachButton.disabled = !selectedModelSupportsVision; imageAttachButton.title = selectedModelSupportsVision ? "Attach images to this vision-capable model" : "Current model is text-only. Select a model marked Images."; }
  if (!selectedModelSupportsVision && selectedChatImages.length) { chatNote.textContent = "Selected model is text-only. Your attached images remain selected, but switch to an Images model before sending."; }
  else chatNote.textContent = "Selected model: " + option.textContent;
});

loadProviderModels();
