import { Router } from "express";
import { generateReply, streamReply } from "../services/ai-provider.js";
import { requireAuth, requireSameOrigin } from "../middleware/require-auth.js";

const router = Router();

// Keep guest chat available by default; deployments can require a verified session.
router.use((req, res, next) => {
  if (process.env.CHAT_AUTH_REQUIRED !== "true") return next();
  return requireSameOrigin(req, res, () => requireAuth(req, res, next));
});
const requestBuckets = new Map();
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 20;
const MAX_MESSAGE_CHARS = 8_000;
const MAX_HISTORY = 20;
const MAX_INCOMING_MESSAGES = 100;
const MAX_TRACKED_IPS = 5_000;
let lastBucketCleanup = 0;

function withinRateLimit(ip) {
  const now = Date.now();
  if (now - lastBucketCleanup >= WINDOW_MS) {
    for (const [key, bucket] of requestBuckets) {
      if (now - bucket.startedAt >= WINDOW_MS) requestBuckets.delete(key);
    }
    lastBucketCleanup = now;
  }

  const current = requestBuckets.get(ip);
  if (!current || now - current.startedAt >= WINDOW_MS) {
    if (!current && requestBuckets.size >= MAX_TRACKED_IPS) return false;
    requestBuckets.set(ip, { startedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= MAX_REQUESTS;
}

function rateLimitResponse(res) {
  res.set("Retry-After", String(Math.ceil(WINDOW_MS / 1000)));
  return res.status(429).json({ error: "Too many requests. Please wait a minute and try again." });
}

function validateMessages(incoming) {
  if (!Array.isArray(incoming) || incoming.length === 0 || incoming.length > MAX_INCOMING_MESSAGES) return null;
  const messages = incoming.slice(-MAX_HISTORY);
  const valid = messages.every((message) =>
    message && typeof message === "object" && !Array.isArray(message) &&
    ["user", "assistant"].includes(message.role) &&
    typeof message.content === "string" && message.content.trim().length > 0 &&
    message.content.length <= MAX_MESSAGE_CHARS
  );
  if (!valid || messages.at(-1)?.role !== "user") return null;
  return messages.map(({ role, content }) => ({ role, content: content.trim() }));
}

function publicErrorMessage(error) {
  if (error.status === 503) return error.message;
  if (error.status === 429) return "The AI provider is busy. Please wait and try again.";
  if (error.status === 504) return "The AI provider took too long to respond. Please try again.";
  return "AI service is temporarily unavailable. Please check server settings and try again.";
}

function sendError(res, error) {
  const status = Number.isInteger(error.status) ? error.status : 502;
  if (status >= 500) console.error("[HIRA AI provider]", error.message);
  return res.status(status).json({ error: publicErrorMessage(error) });
}

router.post("/", async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  if (!withinRateLimit(ip)) return rateLimitResponse(res);
  if (!Array.isArray(req.body?.messages)) return res.status(400).json({ error: "A messages array is required." });
  const messages = validateMessages(req.body.messages);
  if (!messages) return res.status(400).json({ error: "Messages must contain valid user/assistant text, ending with a user message, with no more than 100 incoming messages and 8,000 characters each." });
  try {
    const selection = { providerId: req.body?.providerId, model: req.body?.model };
    const reply = await generateReply(messages, selection);
    return res.json({ reply, model: req.body?.model || process.env.AI_MODEL, providerId: req.body?.providerId || "default" });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post("/stream", async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  if (!withinRateLimit(ip)) return res.status(429).json({ error: "Too many requests. Please wait a minute and try again." });
  if (!Array.isArray(req.body?.messages)) return res.status(400).json({ error: "A messages array is required." });
  const messages = validateMessages(req.body.messages);
  if (!messages) return res.status(400).json({ error: "Messages must contain valid user/assistant text, ending with a user message (maximum 8,000 characters each)." });

  const controller = new AbortController();
  let clientDisconnected = false;
  req.on("aborted", () => { clientDisconnected = true; controller.abort(); });
  res.on("close", () => {
    if (!res.writableEnded) { clientDisconnected = true; controller.abort(); }
  });

  try {
    res.status(200);
    res.set({
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no"
    });
    const selection = { providerId: req.body?.providerId, model: req.body?.model };
    const reply = await streamReply(messages, (delta) => {
      if (!clientDisconnected && !res.destroyed) res.write(JSON.stringify({ delta }) + "\n");
    }, { signal: controller.signal, ...selection });
    if (!clientDisconnected && !res.destroyed) {
      res.write(JSON.stringify({ done: true, model: selection.model || process.env.AI_MODEL, providerId: selection.providerId || "default", reply }) + "\n");
      res.end();
    }
  } catch (error) {
    if (clientDisconnected || error.name === "AbortError") return;
    if (!res.headersSent) return sendError(res, error);
    if (!res.destroyed) {
      res.write(JSON.stringify({ error: publicErrorMessage(error) }) + "\n");
      res.end();
    }
  }
});

export default router;
