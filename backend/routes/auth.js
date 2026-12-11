import { Router } from "express";
import { randomBytes, createHash, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  createUser,
  findUserByEmail,
  createSession,
  findActiveSession,
  revokeSession,
  createOneTimeToken,
  consumeEmailVerificationToken,
  consumePasswordResetToken,
  updateUserProfile,
  updatePasswordAndRevokeSessions,
  exportUserData,
  permanentlyDeleteUser,
  listUserFileStorageKeys
} from "../db/repositories.js";
import { sendAccountEmail } from "../services/email.js";
import { isDatabaseConfigured } from "../db/pool.js";
import { removeStoredUpload } from "../services/file-storage.js";

const router = Router();
const scrypt = promisify(scryptCallback);
const SESSION_COOKIE = "hira_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const PASSWORD_MIN_LENGTH = 12;
const authBuckets = new Map();
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 10;

router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function createOneTimeSecret() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

async function sendVerification(user) {
  const { token, tokenHash } = createOneTimeSecret();
  await createOneTimeToken({ kind: "verification", userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) });
  if (!process.env.APP_BASE_URL) return false;
  const link = new URL("/verify-email.html?token=" + encodeURIComponent(token), process.env.APP_BASE_URL).toString();
  return sendAccountEmail({ to: user.email, subject: "Verify your HIRA AI email", text: "Verify your HIRA AI email within 24 hours: " + link });
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt.toString("hex")}$${Buffer.from(derived).toString("hex")}`;
}

async function verifyPassword(password, encoded) {
  if (typeof encoded !== "string") return false;
  const parts = encoded.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt" ||
      parts[1] !== "16384" || parts[2] !== "8" || parts[3] !== "1" ||
      !/^[a-f0-9]{32}$/i.test(parts[4]) || !/^[a-f0-9]{128}$/i.test(parts[5])) {
    return false;
  }
  const expected = Buffer.from(parts[5], "hex");
  const actual = Buffer.from(await scrypt(password, Buffer.from(parts[4], "hex"), 64, {
    N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024
  }));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function getCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const item of header.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) {
      return item.slice(separator + 1).trim();
    }
  }
  return null;
}

function setSessionCookie(res, token) {
  res.setHeader("Set-Cookie", [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    ...(process.env.NODE_ENV === "production" ? ["Secure"] : [])
  ].join("; "));
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    ...(process.env.NODE_ENV === "production" ? ["Secure"] : [])
  ].join("; "));
}

function allowRequest(req, res, next) {
  const origin = req.get("Origin");
  if (origin) {
    let sameOrigin = false;
    try { sameOrigin = new URL(origin).origin === `${req.protocol}://${req.get("host")}`; } catch { sameOrigin = false; }
    const allowed = (process.env.CORS_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean);
    if (!sameOrigin && !allowed.includes(origin)) {
      return res.status(403).json({ error: "This origin is not allowed." });
    }
  }

  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  for (const [key, bucket] of authBuckets) {
    if (now - bucket.startedAt >= AUTH_WINDOW_MS) authBuckets.delete(key);
  }
  let bucket = authBuckets.get(ip);
  if (!bucket || now - bucket.startedAt >= AUTH_WINDOW_MS) {
    if (!bucket && authBuckets.size >= 5_000) {
      return res.status(429).json({ error: "Too many authentication requests. Try again later." });
    }
    bucket = { startedAt: now, count: 0 };
    authBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  if (bucket.count > AUTH_MAX_ATTEMPTS) {
    res.set("Retry-After", String(Math.ceil(AUTH_WINDOW_MS / 1000)));
    return res.status(429).json({ error: "Too many authentication attempts. Try again in 15 minutes." });
  }
  next();
}

function databaseRequired(_req, res, next) {
  if (!isDatabaseConfigured()) {
    return res.status(503).json({ error: "Account services are not available until the database is configured." });
  }
  next();
}

async function issueSession(user, res) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  await createSession({ userId: user.id, tokenHash: hashToken(token), expiresAt });
  setSessionCookie(res, token);
}

router.post("/signup", allowRequest, async (req, res) => {
  const { email, password, displayName = "" } = req.body || {};
  if (typeof email !== "string" || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH ||
      password.length > 128 || typeof displayName !== "string" || displayName.length > 80) {
    return res.status(400).json({
      error: "Enter a valid email, a password of 12–128 characters, and a display name up to 80 characters."
    });
  }

  if (!isDatabaseConfigured()) {
    return res.status(503).json({ error: "Account services are not available until the database is configured." });
  }

  try {
    const passwordHash = await hashPassword(password);
    const user = await createUser({ email, passwordHash, displayName });
    await issueSession(user, res);
    let verificationEmailSent = false;
    try { verificationEmailSent = await sendVerification(user); }
    catch (mailError) { console.error("[HIRA AI verification email]", mailError.message); }
    return res.status(201).json({ ok: true, user, verificationEmailSent });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "An account with that email already exists." });
    console.error("[HIRA AI auth signup]", error.message);
    return res.status(500).json({ error: "Account could not be created. Please try again." });
  }
});

router.post("/login", allowRequest, async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== "string" || email.length > 254 ||
      typeof password !== "string" || password.length > 128) {
    return res.status(400).json({ error: "Enter your email and password." });
  }
  if (!isDatabaseConfigured()) {
    return res.status(503).json({ error: "Account services are not available until the database is configured." });
  }

  try {
    const user = await findUserByEmail(email);
    const fallbackHash = "scrypt$16384$8$1$00000000000000000000000000000000$" + "00".repeat(64);
    const validPassword = await verifyPassword(password, user?.passwordHash || fallbackHash);
    if (!user || !validPassword || user.status !== "active") {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }
    await issueSession(user, res);
    return res.json({
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        emailVerifiedAt: user.emailVerifiedAt,
        status: user.status
      }
    });
  } catch (error) {
    console.error("[HIRA AI auth login]", error.message);
    return res.status(500).json({ error: "Login could not be completed. Please try again." });
  }
});

router.get("/me", databaseRequired, async (req, res) => {
  const token = getCookie(req, SESSION_COOKIE);
  if (!token || !/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
    return res.status(401).json({ error: "You are not signed in." });
  }
  try {
    const session = await findActiveSession(hashToken(token));
    if (!session) {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Your session is invalid or expired. Please sign in again." });
    }
    return res.json({
      ok: true,
      user: {
        id: session.user_id,
        email: session.email,
        displayName: session.display_name,
        status: session.status,
        emailVerifiedAt: session.email_verified_at
      }
    });
  } catch (error) {
    console.error("[HIRA AI auth session]", error.message);
    return res.status(500).json({ error: "Could not verify your session." });
  }
});

router.post("/logout", allowRequest, databaseRequired, async (req, res) => {
  const token = getCookie(req, SESSION_COOKIE);
  try {
    if (token && /^[A-Za-z0-9_-]{40,50}$/.test(token)) {
      await revokeSession(hashToken(token));
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  } catch (error) {
    console.error("[HIRA AI auth logout]", error.message);
    return res.status(500).json({ error: "Logout could not be completed." });
  }
});

router.post("/request-verification", allowRequest, databaseRequired, async (req, res) => {
  const token = getCookie(req, SESSION_COOKIE);
  if (!token || !/^[A-Za-z0-9_-]{40,50}$/.test(token)) return res.status(401).json({ error: "Sign in to request email verification." });
  try {
    const session = await findActiveSession(hashToken(token));
    if (!session) return res.status(401).json({ error: "Your session is invalid or expired." });
    if (session.email_verified_at) return res.json({ ok: true, alreadyVerified: true });
    const sent = await sendVerification({ id: session.user_id, email: session.email });
    return res.status(202).json({ ok: true, emailSent: sent });
  } catch (error) {
    console.error("[HIRA AI verification request]", error.message);
    return res.status(500).json({ error: "Could not request email verification." });
  }
});

router.post("/verify-email", allowRequest, databaseRequired, async (req, res) => {
  const token = req.body?.token;
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,50}$/.test(token)) return res.status(400).json({ error: "A valid verification token is required." });
  try {
    const verified = await consumeEmailVerificationToken(hashToken(token));
    if (!verified) return res.status(400).json({ error: "This verification link is invalid, expired, or already used." });
    return res.json({ ok: true, emailVerified: true });
  } catch (error) {
    console.error("[HIRA AI email verification]", error.message);
    return res.status(500).json({ error: "Email verification could not be completed." });
  }
});

router.post("/forgot-password", allowRequest, databaseRequired, async (req, res) => {
  const email = req.body?.email;
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return res.status(400).json({ error: "Enter a valid email address." });
  try {
    const user = await findUserByEmail(email);
    if (user && user.status === "active") {
      const { token, tokenHash } = createOneTimeSecret();
      await createOneTimeToken({ kind: "password-reset", userId: user.id, tokenHash, expiresAt: new Date(Date.now() + 30 * 60 * 1000) });
      if (process.env.APP_BASE_URL) {
        const link = new URL("/reset-password.html?token=" + encodeURIComponent(token), process.env.APP_BASE_URL).toString();
        try { await sendAccountEmail({ to: user.email, subject: "Reset your HIRA AI password", text: "This reset link expires in 30 minutes: " + link }); }
        catch (mailError) { console.error("[HIRA AI password email]", mailError.message); }
      }
    }
    return res.status(202).json({ ok: true, message: "If an active account exists, reset instructions will be sent when email delivery is configured." });
  } catch (error) {
    console.error("[HIRA AI password reset request]", error.message);
    return res.status(500).json({ error: "Could not process the password reset request." });
  }
});

router.post("/reset-password", allowRequest, databaseRequired, async (req, res) => {
  const { token, password } = req.body || {};
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,50}$/.test(token) || typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH || password.length > 128) return res.status(400).json({ error: "Provide a valid reset token and a password of 12–128 characters." });
  try {
    const passwordHash = await hashPassword(password);
    const changed = await consumePasswordResetToken({ tokenHash: hashToken(token), passwordHash });
    if (!changed) return res.status(400).json({ error: "This password reset link is invalid, expired, or already used." });
    clearSessionCookie(res);
    return res.json({ ok: true, passwordReset: true, sessionsRevoked: true });
  } catch (error) {
    console.error("[HIRA AI password reset]", error.message);
    return res.status(500).json({ error: "Password could not be reset. Please try again." });
  }
});


router.patch("/profile", allowRequest, databaseRequired, async (req, res) => {
  const token = getCookie(req, SESSION_COOKIE);
  const displayName = req.body?.displayName;
  if (typeof displayName !== "string" || !displayName.trim() || displayName.trim().length > 80) {
    return res.status(400).json({ error: "Display name must contain 1–80 characters." });
  }
  try {
    const session = token && /^[A-Za-z0-9_-]{40,50}$/.test(token) ? await findActiveSession(hashToken(token)) : null;
    if (!session) return res.status(401).json({ error: "Sign in to update your profile." });
    const user = await updateUserProfile({ userId: session.user_id, displayName });
    if (!user) return res.status(404).json({ error: "Account not found." });
    return res.json({ ok: true, user });
  } catch (error) {
    console.error("[HIRA AI profile update]", error.message);
    return res.status(500).json({ error: "Profile could not be updated." });
  }
});

router.post("/change-password", allowRequest, databaseRequired, async (req, res) => {
  const token = getCookie(req, SESSION_COOKIE);
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== "string" || currentPassword.length > 128 ||
      typeof newPassword !== "string" || newPassword.length < PASSWORD_MIN_LENGTH || newPassword.length > 128) {
    return res.status(400).json({ error: "Enter your current password and a new password of 12–128 characters." });
  }
  try {
    const session = token && /^[A-Za-z0-9_-]{40,50}$/.test(token) ? await findActiveSession(hashToken(token)) : null;
    if (!session) return res.status(401).json({ error: "Sign in again to change your password." });
    const user = await findUserByEmail(session.email);
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      return res.status(400).json({ error: "Current password is incorrect." });
    }
    const passwordHash = await hashPassword(newPassword);
    const changed = await updatePasswordAndRevokeSessions({ userId: session.user_id, passwordHash });
    if (!changed) return res.status(404).json({ error: "Account not found." });
    await issueSession({ id: session.user_id }, res);
    return res.json({ ok: true, passwordChanged: true, otherSessionsRevoked: true });
  } catch (error) {
    console.error("[HIRA AI password change]", error.message);
    return res.status(500).json({ error: "Password could not be changed." });
  }
});


router.get("/export", databaseRequired, async (req, res) => {
  const token = getCookie(req, SESSION_COOKIE);
  try {
    const session = token && /^[A-Za-z0-9_-]{40,50}$/.test(token) ? await findActiveSession(hashToken(token)) : null;
    if (!session) return res.status(401).json({ error: "Sign in to export your account data." });
    const data = await exportUserData({ userId: session.user_id });
    if (!data) return res.status(404).json({ error: "Account not found." });
    res.set("Content-Type", "application/json; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="hira-ai-account-export.json"');
    return res.json(data);
  } catch (error) {
    console.error("[HIRA AI data export]", error.message);
    return res.status(500).json({ error: "Account data could not be exported." });
  }
});

router.delete("/account", allowRequest, databaseRequired, async (req, res) => {
  const token = getCookie(req, SESSION_COOKIE);
  const { password, confirmation } = req.body || {};
  if (typeof password !== "string" || password.length > 128 || confirmation !== "DELETE MY ACCOUNT") {
    return res.status(400).json({ error: 'Enter your password and the exact confirmation text "DELETE MY ACCOUNT".' });
  }
  try {
    const session = token && /^[A-Za-z0-9_-]{40,50}$/.test(token) ? await findActiveSession(hashToken(token)) : null;
    if (!session) return res.status(401).json({ error: "Sign in again before deleting your account." });
    const user = await findUserByEmail(session.email);
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return res.status(400).json({ error: "Password is incorrect." });
    }
    const fileKeys = await listUserFileStorageKeys({ userId: session.user_id });
    const deleted = await permanentlyDeleteUser({ userId: session.user_id });
    if (!deleted) return res.status(404).json({ error: "Account not found." });
    await Promise.all(fileKeys.map((key) => removeStoredUpload(key).catch((fileError) => {
      console.error("[HIRA AI account file cleanup]", fileError.message);
    })));
    clearSessionCookie(res);
    return res.json({ ok: true, accountDeleted: true, associatedDataDeleted: true });
  } catch (error) {
    console.error("[HIRA AI account deletion]", error.message);
    return res.status(500).json({ error: "Account could not be deleted." });
  }
});

export default router;
