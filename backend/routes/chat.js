import { Router } from "express";
import { generateReply } from "../services/ai-provider.js";

const router = Router();
const requestBuckets = new Map();
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 20;
const MAX_MESSAGE_CHARS = 8_000;
const MAX_HISTORY = 20;

function withinRateLimit(ip) {
  const now = Date.now();
  const current = requestBuckets.get(ip);
  if (!current || now - current.startedAt >= WINDOW_MS) {
    requestBuckets.set(ip, { startedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  return current.count <= MAX_REQUESTS;
}

router.post("/", async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  if (!withinRateLimit(ip)) {
    return res.status(429).json({ error: "Too many requests. Please wait a minute and try again." });
  }

  const incoming = req.body?.messages;
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return res.status(400).json({ error: "Send a messages array containing at least one message." });
  }

  const messages = incoming.slice(-MAX_HISTORY);
  const valid = messages.every((message) =>
    message &&
    ["user", "assistant"].includes(message.role) &&
    typeof message.content === "string" &&
    message.content.trim().length > 0 &&
    message.content.length <= MAX_MESSAGE_CHARS
  );

  if (!valid || messages[messages.length - 1]?.role !== "user") {
    return res.status(400).json({ error: "Messages must contain valid user/assistant text, ending with a user message (maximum 8,000 characters each)." });
  }

  try {
    const reply = await generateReply(messages);
    return res.json({ reply, model: process.env.AI_MODEL });
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 502;
    if (status >= 500) console.error("[HIRA AI provider]", error.message);
    return res.status(status).json({
      error: status === 503 ? error.message : "AI service is temporarily unavailable. Please check server settings and try again."
    });
  }
});

export default router;
