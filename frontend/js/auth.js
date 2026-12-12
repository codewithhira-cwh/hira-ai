const overlay = document.querySelector("#auth-overlay");
const openButton = document.querySelector("#auth-open");
const closeButton = document.querySelector("#auth-close");
const form = document.querySelector("#auth-form");
const loginTab = document.querySelector("#login-tab");
const signupTab = document.querySelector("#signup-tab");
const displayName = document.querySelector("#auth-display-name");
const displayNameLabel = document.querySelector("#display-name-label");
const email = document.querySelector("#auth-email");
const password = document.querySelector("#auth-password");
const message = document.querySelector("#auth-message");
const submit = document.querySelector("#auth-submit");
const account = document.querySelector("#auth-account");
const accountName = document.querySelector("#auth-user-name");
const accountEmail = document.querySelector("#auth-user-email");
const accountAvatar = document.querySelector("#auth-user-avatar");
const verificationStatus = document.querySelector("#auth-verification-status");
const verifyEmailButton = document.querySelector("#auth-verify-email");
const logoutButton = document.querySelector("#auth-logout");
const profileForm = document.querySelector("#profile-form");
const profileDisplayName = document.querySelector("#profile-display-name");
const changePasswordForm = document.querySelector("#change-password-form");
const accountSettingsMessage = document.querySelector("#account-settings-message");
const title = document.querySelector("#auth-title");
const subtitle = document.querySelector("#auth-subtitle");

let mode = "login";
let currentUser = null;
let busy = false;
let authStateRequestSequence = 0;

function setMessage(text, success = false) {
  message.textContent = text;
  message.classList.toggle("success", success);
}

function setMode(nextMode) {
  mode = nextMode === "signup" ? "signup" : "login";
  const signup = mode === "signup";
  loginTab.classList.toggle("active", !signup);
  signupTab.classList.toggle("active", signup);
  loginTab.setAttribute("aria-selected", String(!signup));
  signupTab.setAttribute("aria-selected", String(signup));
  displayName.hidden = !signup;
  displayNameLabel.hidden = !signup;
  displayName.required = signup;
  password.autocomplete = signup ? "new-password" : "current-password";
  password.minLength = signup ? 12 : 1;
  password.placeholder = signup ? "At least 12 characters" : "Your password";
  submit.textContent = signup ? "Create account" : "Sign in";
  title.textContent = signup ? "Create your HIRA AI account" : "Welcome to HIRA AI";
  subtitle.textContent = signup ? "Create an account to access your workspace." : "Sign in to your personal AI workspace.";
  setMessage("");
}

function renderAccount(user) {
  authStateRequestSequence++;
  currentUser = user || null;
  const signedIn = Boolean(currentUser);
  form.hidden = signedIn;
  document.querySelector(".auth-tabs").hidden = signedIn;
  account.hidden = !signedIn;
  if (signedIn) {
    const name = currentUser.displayName || currentUser.email?.split("@")[0] || "HIRA AI user";
    accountName.textContent = name;
    profileDisplayName.value = currentUser.displayName || "";
    accountEmail.textContent = currentUser.email || "";
    accountAvatar.textContent = name.trim().charAt(0).toUpperCase() || "H";
    const verified = Boolean(currentUser.emailVerifiedAt);
    verificationStatus.textContent = verified ? "Email verified" : "Email not verified";
    verifyEmailButton.hidden = verified;
    openButton.textContent = name;
    openButton.setAttribute("aria-label", "Account: " + name);
    title.textContent = "Your account";
    subtitle.textContent = "Signed in to HIRA AI.";
  } else {
    verificationStatus.textContent = "";
    verifyEmailButton.hidden = true;
    openButton.textContent = "Sign in";
    openButton.setAttribute("aria-label", "Sign in to HIRA AI");
    setMode("login");
  }
  document.dispatchEvent(new CustomEvent("hira-auth-changed", { detail: { user: currentUser } }));
}

function openAuth() {
  overlay.hidden = false;
  if (currentUser) {
    form.hidden = true;
    document.querySelector(".auth-tabs").hidden = true;
    account.hidden = false;
  } else {
    form.hidden = false;
    document.querySelector(".auth-tabs").hidden = false;
    account.hidden = true;
    setMode(mode);
  }
  closeButton.focus();
}

function closeAuth() {
  overlay.hidden = true;
  openButton.focus();
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "Account request failed.");
    error.status = response.status;
    throw error;
  }
  return data;
}

async function loadCurrentUser() {
  const requestSequence = ++authStateRequestSequence;
  try {
    const data = await requestJson("/api/auth/me", { method: "GET", headers: {} });
    if (requestSequence !== authStateRequestSequence) return;
    renderAccount(data.user);
  } catch (error) {
    if (requestSequence !== authStateRequestSequence) return;
    if (error.status === 401) renderAccount(null);
    else if (error.status === 503) {
      openButton.title = "Database setup is required before accounts can be used.";
    } else {
      openButton.title = "Could not verify account status.";
    }
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  if (!form.reportValidity()) return;
  busy = true;
  submit.disabled = true;
  setMessage(mode === "signup" ? "Creating your account…" : "Signing in…");
  try {
    const payload = {
      email: email.value.trim(),
      password: password.value,
      ...(mode === "signup" ? { displayName: displayName.value.trim() } : {})
    };
    const data = await requestJson("/api/auth/" + mode, {
      method: "POST",
      body: JSON.stringify(payload)
    });
    password.value = "";
    renderAccount(data.user);
    setMessage(mode === "signup" ? "Account created successfully." : "Signed in successfully.", true);
    window.setTimeout(() => { if (!overlay.hidden) closeAuth(); }, 650);
  } catch (error) {
    setMessage(error.message || "Could not complete account request.");
  } finally {
    busy = false;
    submit.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  logoutButton.disabled = true;
  try {
    await requestJson("/api/auth/logout", { method: "POST", body: "{}" });
    password.value = "";
    renderAccount(null);
    closeAuth();
  } catch (error) {
    setMessage(error.message || "Could not sign out.");
  } finally {
    busy = false;
    logoutButton.disabled = false;
  }
});

openButton.addEventListener("click", openAuth);
closeButton.addEventListener("click", closeAuth);
overlay.addEventListener("click", (event) => {
  if (event.target === overlay) closeAuth();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !overlay.hidden) closeAuth();
});
loginTab.addEventListener("click", () => setMode("login"));
signupTab.addEventListener("click", () => setMode("signup"));

renderAccount(null);
loadCurrentUser();

verifyEmailButton.addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  verifyEmailButton.disabled = true;
  try {
    const data = await requestJson("/api/auth/request-verification", { method: "POST", body: "{}" });
    verificationStatus.textContent = data.alreadyVerified ? "Email verified" : data.emailSent ? "Verification email sent. Check your inbox." : "Email delivery is not configured on the server yet.";
  } catch (error) {
    verificationStatus.textContent = error.message || "Could not request verification email.";
  } finally {
    busy = false;
    verifyEmailButton.disabled = false;
  }
});

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !profileForm.reportValidity()) return;
  busy = true;
  const button = profileForm.querySelector("button");
  button.disabled = true;
  try {
    const data = await requestJson("/api/auth/profile", { method: "PATCH", body: JSON.stringify({ displayName: profileDisplayName.value.trim() }) });
    renderAccount(data.user);
    accountSettingsMessage.textContent = "Profile updated.";
  } catch (error) {
    accountSettingsMessage.textContent = error.message || "Profile update failed.";
  } finally { busy = false; button.disabled = false; }
});

changePasswordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !changePasswordForm.reportValidity()) return;
  const currentPassword = document.querySelector("#current-password").value;
  const newPassword = document.querySelector("#new-account-password").value;
  if (currentPassword === newPassword) {
    accountSettingsMessage.textContent = "Choose a different new password.";
    return;
  }
  busy = true;
  const button = changePasswordForm.querySelector("button");
  button.disabled = true;
  try {
    await requestJson("/api/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword, newPassword }) });
    changePasswordForm.reset();
    accountSettingsMessage.textContent = "Password changed. Other sessions have been signed out.";
  } catch (error) {
    accountSettingsMessage.textContent = error.message || "Password change failed.";
  } finally { busy = false; button.disabled = false; }
});

const exportAccountButton = document.querySelector("#export-account-data");
const deleteAccountForm = document.querySelector("#delete-account-form");

exportAccountButton.addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  exportAccountButton.disabled = true;
  try {
    const response = await fetch("/api/auth/export", { credentials: "same-origin", headers: { Accept: "application/json" } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not export account data.");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "hira-ai-account-export.json";
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    accountSettingsMessage.textContent = "Your account export has been prepared.";
  } catch (error) {
    accountSettingsMessage.textContent = error.message || "Data export failed.";
  } finally { busy = false; exportAccountButton.disabled = false; }
});

deleteAccountForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !deleteAccountForm.reportValidity()) return;
  const passwordInput = document.querySelector("#delete-account-password");
  const confirmationInput = document.querySelector("#delete-account-confirmation");
  if (confirmationInput.value !== "DELETE MY ACCOUNT") {
    accountSettingsMessage.textContent = "Confirmation text does not match.";
    return;
  }
  if (!window.confirm("This permanently deletes your HIRA AI account and cloud chat data. Continue?")) return;
  busy = true;
  const button = deleteAccountForm.querySelector("button");
  button.disabled = true;
  try {
    await requestJson("/api/auth/account", {
      method: "DELETE",
      body: JSON.stringify({ password: passwordInput.value, confirmation: confirmationInput.value })
    });
    renderAccount(null);
    accountSettingsMessage.textContent = "Account and associated cloud data deleted.";
    deleteAccountForm.reset();
  } catch (error) {
    accountSettingsMessage.textContent = error.message || "Account deletion failed.";
  } finally { busy = false; button.disabled = false; }
});


const providerForm = document.querySelector("#provider-credential-form");
const providerSelect = document.querySelector("#vault-provider");
const providerNameInput = document.querySelector("#vault-display-name");
const providerKeyInput = document.querySelector("#vault-api-key");
const providerList = document.querySelector("#provider-credential-list");
const providerMessage = document.querySelector("#provider-vault-message");
const useAccountProvider = document.querySelector("#use-account-provider");
const PROVIDER_MODE_KEY = "hira-ai-use-account-provider-v1";
if (useAccountProvider) {
  try { useAccountProvider.checked = localStorage.getItem(PROVIDER_MODE_KEY) === "true"; } catch {}
  useAccountProvider.addEventListener("change", () => {
    try { localStorage.setItem(PROVIDER_MODE_KEY, String(useAccountProvider.checked)); } catch {}
    providerMessage.textContent = useAccountProvider.checked
      ? "Saved credential mode enabled. Select a provider with a saved credential."
      : "Server-configured provider credentials will be used.";
  });
}

async function loadRegisteredProviders() {
  if (!providerSelect) return;
  try {
    const response = await fetch("/api/models/account", {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load account provider status.");
    providerSelect.replaceChildren();
    for (const provider of data.providers || []) {
      const option = document.createElement("option");
      option.value = provider.id;
      const status = provider.accountConfigured
        ? "Personal credential saved"
        : provider.configured ? "Server credential ready" : "Not configured";
      option.textContent = provider.name + " · " + status;
      providerSelect.append(option);
    }
    if (!providerSelect.options.length) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "No registered providers";
      providerSelect.append(option);
    }
  } catch (error) {
    providerSelect.replaceChildren();
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "Provider registry unavailable";
    providerSelect.append(option);
    providerMessage.textContent = error.message;
  }
}

async function loadSavedProviderCredentials() {
  if (!currentUser || !providerList) return;
  providerList.replaceChildren();
  try {
    const data = await requestJson("/api/account/providers", { method: "GET", headers: {} });
    if (useAccountProvider) useAccountProvider.disabled = data.credentials?.length === 0;
    if (!data.credentials?.length) {
      const empty = document.createElement("p");
      empty.textContent = "No personal provider credentials saved.";
      providerList.append(empty);
      return;
    }
    for (const credential of data.credentials) {
      const item = document.createElement("div");
      item.className = "provider-credential-item";
      const details = document.createElement("span");
      details.textContent = credential.displayName + " · " + credential.providerId + " · Encrypted";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Delete";
      remove.addEventListener("click", async () => {
        if (!window.confirm("Delete this saved provider credential?")) return;
        remove.disabled = true;
        try {
          await requestJson("/api/account/providers/" + encodeURIComponent(credential.providerId), { method: "DELETE", body: "{}" });
          providerMessage.textContent = "Saved credential deleted.";
          await loadSavedProviderCredentials();
        } catch (error) {
          providerMessage.textContent = error.message || "Could not delete credential.";
          remove.disabled = false;
        }
      });
      item.append(details, remove);
      providerList.append(item);
    }
  } catch (error) {
    const note = document.createElement("p");
    note.textContent = error.message || "Could not load saved credentials.";
    providerList.append(note);
  }
}

providerForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !providerForm.reportValidity()) return;
  const providerId = providerSelect.value;
  if (!providerId) {
    providerMessage.textContent = "Choose a registered provider first.";
    return;
  }
  busy = true;
  const saveButton = document.querySelector("#vault-save");
  saveButton.disabled = true;
  providerMessage.textContent = "Encrypting and saving credential…";
  try {
    await requestJson("/api/account/providers/" + encodeURIComponent(providerId), {
      method: "PUT",
      body: JSON.stringify({
        displayName: providerNameInput.value.trim(),
        apiKey: providerKeyInput.value
      })
    });
    providerKeyInput.value = "";
    providerForm.reset();
    providerMessage.textContent = "Credential encrypted and saved. The secret cannot be viewed again.";
    await loadSavedProviderCredentials();
  } catch (error) {
    providerMessage.textContent = error.message || "Could not save provider credential.";
  } finally {
    providerKeyInput.value = "";
    busy = false;
    saveButton.disabled = false;
  }
});

document.addEventListener("hira-auth-changed", async (event) => {
  const signedIn = Boolean(event.detail?.user);
  if (providerForm) providerForm.hidden = !signedIn;
  if (useAccountProvider) useAccountProvider.disabled = !signedIn;
  if (!signedIn) {
    providerList?.replaceChildren();
    if (providerList) {
      const note = document.createElement("p");
      note.textContent = "Sign in to manage saved providers.";
      providerList.append(note);
    }
    if (useAccountProvider) useAccountProvider.checked = false;
    return;
  }
  await Promise.all([loadRegisteredProviders(), loadSavedProviderCredentials()]);
});

const memoryEnabled = document.querySelector("#memory-enabled");
const memoryForm = document.querySelector("#memory-form");
const memoryContent = document.querySelector("#memory-content");
const memoryCategory = document.querySelector("#memory-category");
const memoryProjectName = document.querySelector("#memory-project-name");
const memoryProjectNameLabel = document.querySelector("#memory-project-name-label");
const memoryProjectContext = document.querySelector("#memory-project-context");
const memoryList = document.querySelector("#memory-list");
const memoryMessage = document.querySelector("#memory-message");

async function loadMemorySettings() {
  if (!memoryList || !currentUser) return;
  memoryList.replaceChildren();
  memoryEnabled.disabled = true;
  try {
    const data = await requestJson("/api/memory", { method: "GET", headers: {} });
    memoryEnabled.checked = data.enabled === true;
    memoryEnabled.disabled = false;
    const selectedProject = memoryProjectContext.value;
    const projects = [...new Set((data.memories || [])
      .filter((item) => item.category === "project" && item.project_name)
      .map((item) => item.project_name))].sort((a, b) => a.localeCompare(b));
    memoryProjectContext.replaceChildren();
    const generalOption = document.createElement("option");
    generalOption.value = "";
    generalOption.textContent = "General memories only (no project)";
    memoryProjectContext.append(generalOption);
    for (const projectName of projects) {
      const option = document.createElement("option");
      option.value = projectName;
      option.textContent = projectName;
      memoryProjectContext.append(option);
    }
    memoryProjectContext.value = projects.includes(selectedProject) ? selectedProject : "";
    if (!data.memories?.length) {
      const empty = document.createElement("p");
      empty.textContent = "No saved memories. Add one above when you choose.";
      memoryList.append(empty);
      return;
    }
    for (const memory of data.memories) {
      const item = document.createElement("article");
      item.className = "memory-item";
      const content = document.createElement("p");
      content.textContent = memory.content;
      const meta = document.createElement("small");
      meta.textContent = memory.category + (memory.project_name ? " · " + memory.project_name : "") + (memory.active ? " · Active" : " · Paused");
      const actions = document.createElement("div");
      actions.className = "memory-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "Edit";
      edit.addEventListener("click", async () => {
        const next = window.prompt("Edit this saved memory (max 500 characters):", memory.content);
        if (next === null || !next.trim()) return;
        const category = window.prompt("Category: general, preference, or project", memory.category);
        if (category === null) return;
        const cleanCategory = ["general", "preference", "project"].includes(category.trim()) ? category.trim() : memory.category;
        const projectName = cleanCategory === "project"
          ? window.prompt("Project name (max 80 characters):", memory.project_name || "") : null;
        if (cleanCategory === "project" && (!projectName || !projectName.trim())) return;
        try {
          await requestJson("/api/memory/" + encodeURIComponent(memory.id), {
            method: "PATCH",
            body: JSON.stringify({ content: next.trim(), category: cleanCategory, projectName: projectName?.trim() || null, active: memory.active })
          });
          memoryMessage.textContent = "Memory updated.";
          await loadMemorySettings();
        } catch (error) { memoryMessage.textContent = error.message || "Could not update memory."; }
      });
      const pause = document.createElement("button");
      pause.type = "button";
      pause.textContent = memory.active ? "Pause" : "Resume";
      pause.addEventListener("click", async () => {
        pause.disabled = true;
        try {
          await requestJson("/api/memory/" + encodeURIComponent(memory.id), {
            method: "PATCH",
            body: JSON.stringify({ content: memory.content, category: memory.category, projectName: memory.project_name || null, active: !memory.active })
          });
          memoryMessage.textContent = memory.active ? "Memory paused. It will not be included in chats." : "Memory resumed.";
          await loadMemorySettings();
        } catch (error) { memoryMessage.textContent = error.message || "Could not change memory state."; pause.disabled = false; }
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "memory-delete";
      remove.textContent = "Delete";
      remove.addEventListener("click", async () => {
        if (!window.confirm("Permanently delete this saved memory?")) return;
        remove.disabled = true;
        try {
          await requestJson("/api/memory/" + encodeURIComponent(memory.id), { method: "DELETE", body: "{}" });
          memoryMessage.textContent = "Memory deleted.";
          await loadMemorySettings();
        } catch (error) { memoryMessage.textContent = error.message || "Could not delete memory."; remove.disabled = false; }
      });
      actions.append(edit, pause, remove);
      item.append(content, meta, actions);
      memoryList.append(item);
    }
  } catch (error) {
    memoryEnabled.checked = false;
    const note = document.createElement("p");
    note.textContent = error.message || "Memory is unavailable until database setup is complete.";
    memoryList.append(note);
  }
}


memoryCategory?.addEventListener("change", () => {
  const isProject = memoryCategory.value === "project";
  memoryProjectName.hidden = !isProject;
  memoryProjectNameLabel.hidden = !isProject;
  memoryProjectName.required = isProject;
  if (!isProject) memoryProjectName.value = "";
});

memoryEnabled?.addEventListener("change", async () => {
  memoryEnabled.disabled = true;
  try {
    const data = await requestJson("/api/memory/settings", {
      method: "PATCH", body: JSON.stringify({ enabled: memoryEnabled.checked })
    });
    memoryEnabled.checked = data.enabled === true;
    memoryMessage.textContent = data.enabled
      ? "Saved memory is enabled for your chats."
      : "Saved memory is paused for all chats.";
  } catch (error) {
    memoryEnabled.checked = !memoryEnabled.checked;
    memoryMessage.textContent = error.message || "Could not update memory settings.";
  } finally { memoryEnabled.disabled = false; }
});

memoryForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !memoryForm.reportValidity()) return;
  busy = true;
  const button = memoryForm.querySelector("button");
  button.disabled = true;
  try {
    await requestJson("/api/memory", {
      method: "POST",
      body: JSON.stringify({ content: memoryContent.value.trim(), category: memoryCategory.value, projectName: memoryCategory.value === "project" ? memoryProjectName.value.trim() : null })
    });
    memoryForm.reset();
    memoryProjectName.hidden = true;
    memoryProjectNameLabel.hidden = true;
    memoryProjectName.required = false;
    memoryMessage.textContent = "Memory saved. It will only be used when memory is enabled.";
    await loadMemorySettings();
  } catch (error) {
    memoryMessage.textContent = error.message || "Could not save memory.";
  } finally { busy = false; button.disabled = false; }
});

document.addEventListener("hira-auth-changed", (event) => {
  if (event.detail?.user) loadMemorySettings();
  else {
    memoryEnabled.checked = false;
    memoryEnabled.disabled = true;
    memoryProjectContext.replaceChildren();
    const generalOption = document.createElement("option");
    generalOption.value = "";
    generalOption.textContent = "General memories only (no project)";
    memoryProjectContext.append(generalOption);
    memoryProjectName.value = "";
    memoryProjectName.hidden = true;
    memoryProjectName.required = false;
    memoryList.replaceChildren();
    const note = document.createElement("p");
    note.textContent = "Sign in to manage saved memory.";
    memoryList.append(note);
  }
});
