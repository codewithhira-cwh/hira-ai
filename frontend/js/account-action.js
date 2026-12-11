const status = document.querySelector("#action-status");
const token = new URLSearchParams(location.search).get("token") || "";
const mode = location.pathname.endsWith("verify-email.html") ? "verify" : location.pathname.endsWith("reset-password.html") ? "reset" : "forgot";
function show(message, ok = false) { status.textContent = message; status.classList.toggle("success", ok); }
async function post(path, payload) {
  const response = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request could not be completed.");
  return data;
}
if (mode === "verify") {
  if (!token) show("Verification token is missing.");
  else post("/api/auth/verify-email", { token }).then(() => show("Email verified successfully. You can return to HIRA AI.", true)).catch(error => show(error.message));
}
const forgotForm = document.querySelector("#forgot-form");
forgotForm?.addEventListener("submit", async event => {
  event.preventDefault();
  const button = forgotForm.querySelector("button"); button.disabled = true;
  try { const data = await post("/api/auth/forgot-password", { email: document.querySelector("#reset-email").value.trim() }); show(data.message || "If the account exists, instructions will be sent.", true); }
  catch (error) { show(error.message); }
  finally { button.disabled = false; }
});
const resetForm = document.querySelector("#reset-form");
resetForm?.addEventListener("submit", async event => {
  event.preventDefault();
  const password = document.querySelector("#new-password").value;
  const confirm = document.querySelector("#confirm-password").value;
  if (!token) return show("Reset token is missing or invalid.");
  if (password !== confirm) return show("The passwords do not match.");
  const button = resetForm.querySelector("button"); button.disabled = true;
  try { await post("/api/auth/reset-password", { token, password }); resetForm.reset(); show("Password updated. All previous sessions have been signed out. Sign in again.", true); }
  catch (error) { show(error.message); }
  finally { button.disabled = false; }
});
