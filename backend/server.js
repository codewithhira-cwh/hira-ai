import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import chatRouter from "./routes/chat.js";

const app = express();
const port = Number(process.env.PORT) || 3000;
const currentDir = path.dirname(fileURLToPath(import.meta.url));

app.disable("x-powered-by");
// Render and similar hosts sit behind one trusted reverse proxy by default.
app.set("trust proxy", process.env.TRUST_PROXY === "0" ? false : Number(process.env.TRUST_PROXY || 1));

app.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  });
  next();
});

app.use((req, res, next) => {
  const origin = req.get("Origin");
  const allowedOrigins = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (origin) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(origin).host === req.get("host");
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin && !allowedOrigins.includes(origin)) {
      return res.status(403).json({ error: "This origin is not allowed to access HIRA AI." });
    }
    res.vary("Origin");
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.set("Access-Control-Max-Age", "600");
  }

  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.resolve(currentDir, "../frontend")));

app.get("/api/health", (_req, res) => {
  const providerConfigured = Boolean(process.env.AI_API_KEY && process.env.AI_MODEL);
  res.json({
    ok: true,
    name: "HIRA AI API",
    status: providerConfigured ? "chat-ready" : "backend-ready",
    providerConfigured
  });
});

app.use("/api/chat", chatRouter);

app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body is too large. Maximum size is 1 MB." });
  }
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return res.status(400).json({ error: "Request body must contain valid JSON." });
  }
  console.error("[HIRA AI request]", error.message);
  return res.status(500).json({ error: "The server could not process this request." });
});

export default app;

// Importing the app in tests must not start a background server.
const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  app.listen(port, "0.0.0.0", () => {
    console.log(`HIRA AI listening on port ${port}`);
  });
}
