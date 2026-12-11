import { createHash } from "node:crypto";
import { findActiveSession } from "../db/repositories.js";
import { isDatabaseConfigured } from "../db/pool.js";

const SESSION_COOKIE = "hira_session";

function readSessionCookie(req) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === SESSION_COOKIE) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}

export function requireSameOrigin(req, res, next) {
  const origin = req.get("Origin");
  if (!origin) return next();

  let sameOrigin = false;
  try {
    sameOrigin = new URL(origin).origin === `${req.protocol}://${req.get("host")}`;
  } catch {
    sameOrigin = false;
  }

  if (!sameOrigin) {
    return res.status(403).json({ error: "This request origin is not allowed." });
  }
  next();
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

export async function requireAuth(req, res, next) {
  res.setHeader("Cache-Control", "no-store");
  if (!isDatabaseConfigured()) {
    return res.status(503).json({ error: "Account services are unavailable until the database is configured." });
  }

  const token = readSessionCookie(req);
  if (!token || !/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
    return res.status(401).json({ error: "Sign in to access your conversations." });
  }

  try {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const session = await findActiveSession(tokenHash);
    if (!session) {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Your session is invalid or expired. Please sign in again." });
    }

    req.user = {
      id: session.user_id,
      email: session.email,
      displayName: session.display_name,
      status: session.status
    };
    res.setHeader("Cache-Control", "no-store");
    return next();
  } catch (error) {
    console.error("[HIRA AI session]", error.message);
    return res.status(503).json({ error: "Your account session could not be verified right now." });
  }
}
