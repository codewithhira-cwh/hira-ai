import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import chatRouter from "./routes/chat.js";
import authRouter from "./routes/auth.js";
import conversationsRouter from "./routes/conversations.js";
import providerCredentialsRouter from "./routes/provider-credentials.js";
import memoryRouter from "./routes/memory.js";
import filesRouter from "./routes/files.js";
import publicSharesRouter from "./routes/public-shares.js";
import { requireAuth, requireSameOrigin } from "./middleware/require-auth.js";
import { listUserProviderCredentials } from "./db/repositories.js";
import { checkDatabaseConnection, isDatabaseConfigured } from "./db/pool.js";
import { getAvailableModels } from "./services/ai-provider.js";

const app = express();
const port = Number(process.env.PORT) || 3000;
const currentDir = path.dirname(fileURLToPath(import.meta.url));

app.disable("x-powered-by");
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
  const allowedOrigins = (process.env.CORS_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean);
  if (origin) {
    let sameOrigin = false;
    try { sameOrigin = new URL(origin).host === req.get("host"); } catch { sameOrigin = false; }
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

app.get("/api/models", (_req, res) => {
  try { return res.set("Cache-Control", "no-store").json({ providers: getAvailableModels() }); }
  catch (error) { return res.status(500).json({ error: "Provider registry configuration is invalid." }); }
});

app.get("/api/models/account", requireSameOrigin, requireAuth, async (req, res) => {
  try {
    const credentials = await listUserProviderCredentials({ userId: req.user.id });
    const savedIds = new Set(credentials.map((item) => item.providerId));
    const providers = getAvailableModels().map((provider) => ({
      ...provider,
      accountConfigured: savedIds.has(provider.id),
      available: provider.configured || savedIds.has(provider.id)
    }));
    return res.set("Cache-Control", "no-store").json({ providers });
  } catch (error) {
    console.error("[HIRA AI account models]", error.message);
    return res.status(503).json({ error: "Account provider availability is unavailable." });
  }
});

app.get("/api/health", (_req, res) => {
  const providerConfigured = getAvailableModels().some((provider) => provider.configured);
  res.json({
    ok: true,
    name: "HIRA AI API",
    status: providerConfigured ? "chat-ready" : "backend-ready",
    providerConfigured,
    databaseConfigured: isDatabaseConfigured()
  });
});

app.get("/api/health/database", async (_req, res) => {
  const database = await checkDatabaseConnection();
  if (!database.ok) {
    return res.status(503).json({
      ok: false,
      databaseConfigured: database.configured,
      status: database.configured ? "database-unavailable" : "database-not-configured"
    });
  }
  return res.json({ ok: true, databaseConfigured: true, status: "database-connected" });
});

app.use("/api/chat", chatRouter);
app.use("/api/auth", authRouter);
app.use("/api/conversations", conversationsRouter);
app.use("/api/account/providers", providerCredentialsRouter);
app.use("/api/memory", memoryRouter);
app.use("/api/shared", publicSharesRouter);
app.use("/api/files", filesRouter);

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

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  app.listen(port, "0.0.0.0", () => {
    console.log(`HIRA AI listening on port ${port}`);
  });
}
