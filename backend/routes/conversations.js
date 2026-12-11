import { Router } from "express";
import {
  createConversation,
  listConversations,
  getConversation,
  listMessages,
  appendMessage,
  reviseMessage,
  renameConversation,
  deleteConversation
} from "../db/repositories.js";
import { requireAuth, requireSameOrigin } from "../middleware/require-auth.js";

const router = Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

router.use(requireSameOrigin);
router.use(requireAuth);

function validId(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function safeFailure(res, error, label) {
  console.error(`[HIRA AI ${label}]`, error.message);
  return res.status(500).json({ error: "The conversation request could not be completed." });
}

router.get("/", async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 30, 1), 100);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    const search = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (search.length > 100) return res.status(400).json({ error: "Search query must be 100 characters or fewer." });
    const rows = await listConversations({ userId: req.user.id, limit: Math.min(limit, 100) + 1, offset, search });
    const hasMore = rows.length > Math.min(limit, 100);
    const conversations = hasMore ? rows.slice(0, Math.min(limit, 100)) : rows;
    return res.json({ ok: true, conversations, hasMore });
  } catch (error) {
    return safeFailure(res, error, "conversation list");
  }
});

router.post("/", async (req, res) => {
  const title = req.body?.title;
  if (title !== undefined && (typeof title !== "string" || title.length > 160)) {
    return res.status(400).json({ error: "Conversation title must be 160 characters or fewer." });
  }
  try {
    const conversation = await createConversation({
      userId: req.user.id,
      title: typeof title === "string" ? title : "New conversation"
    });
    return res.status(201).json({ ok: true, conversation });
  } catch (error) {
    return safeFailure(res, error, "conversation create");
  }
});

router.get("/:conversationId/messages", async (req, res) => {
  if (!validId(req.params.conversationId)) {
    return res.status(400).json({ error: "A valid conversation ID is required." });
  }
  try {
    const conversation = await getConversation({
      userId: req.user.id,
      conversationId: req.params.conversationId
    });
    if (!conversation) return res.status(404).json({ error: "Conversation not found." });

    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    if (req.query.before !== undefined && (typeof req.query.before !== "string" || !Number.isFinite(Date.parse(req.query.before)))) {
      return res.status(400).json({ error: "The before cursor must be a valid date/time." });
    }
    if (req.query.beforeId !== undefined && (typeof req.query.beforeId !== "string" || !validId(req.query.beforeId))) {
      return res.status(400).json({ error: "The beforeId cursor must be a valid message ID." });
    }
    if ((req.query.before === undefined) !== (req.query.beforeId === undefined)) {
      return res.status(400).json({ error: "Both before and beforeId cursors are required together." });
    }
    const rows = await listMessages({
      userId: req.user.id,
      conversationId: req.params.conversationId,
      limit,
      before: typeof req.query.before === "string" ? req.query.before : undefined,
      beforeId: typeof req.query.beforeId === "string" ? req.query.beforeId : undefined
    });
    const hasMore = rows.length > limit;
    const messages = hasMore ? rows.slice(1) : rows;
    return res.json({ ok: true, conversation, messages, hasMore });
  } catch (error) {
    return safeFailure(res, error, "message list");
  }
});

router.post("/:conversationId/messages", async (req, res) => {
  if (!validId(req.params.conversationId)) {
    return res.status(400).json({ error: "A valid conversation ID is required." });
  }
  const { role, content, model = null, metadata = {} } = req.body || {};
  if (!["user", "assistant"].includes(role) ||
      typeof content !== "string" || !content.trim() || content.length > 100_000 ||
      (model !== null && (typeof model !== "string" || model.length > 120)) ||
      !metadata || typeof metadata !== "object" || Array.isArray(metadata) ||
      JSON.stringify(metadata).length > 20_000) {
    return res.status(400).json({ error: "Provide a valid user/assistant message, optional model, and small metadata object." });
  }
  try {
    const conversation = await getConversation({
      userId: req.user.id,
      conversationId: req.params.conversationId
    });
    if (!conversation) return res.status(404).json({ error: "Conversation not found." });

    const message = await appendMessage({
      userId: req.user.id,
      conversationId: req.params.conversationId,
      role,
      content: content.trim(),
      model,
      metadata
    });
    return res.status(201).json({ ok: true, message });
  } catch (error) {
    if (error.code === "23503") return res.status(404).json({ error: "Conversation not found." });
    return safeFailure(res, error, "message append");
  }
});

router.patch("/:conversationId/messages/:messageId", async (req, res) => {
  if (!validId(req.params.conversationId) || !validId(req.params.messageId)) {
    return res.status(400).json({ error: "Valid conversation and message IDs are required." });
  }
  const { content } = req.body || {};
  if (typeof content !== "string" || !content.trim() || content.length > 100_000) {
    return res.status(400).json({ error: "Message content must be 1–100000 characters." });
  }
  try {
    const conversation = await getConversation({ userId: req.user.id, conversationId: req.params.conversationId });
    if (!conversation) return res.status(404).json({ error: "Conversation not found." });
    const message = await reviseMessage({
      userId: req.user.id,
      conversationId: req.params.conversationId,
      messageId: req.params.messageId,
      content
    });
    if (!message) return res.status(404).json({ error: "User message not found." });
    return res.json({ ok: true, message, laterMessagesDeleted: true });
  } catch (error) {
    return safeFailure(res, error, "message revise");
  }
});

router.patch("/:conversationId", async (req, res) => {
  if (!validId(req.params.conversationId)) {
    return res.status(400).json({ error: "A valid conversation ID is required." });
  }
  const { title } = req.body || {};
  if (typeof title !== "string" || !title.trim() || title.length > 160) {
    return res.status(400).json({ error: "Enter a conversation title of 1–160 characters." });
  }
  try {
    const conversation = await renameConversation({
      userId: req.user.id,
      conversationId: req.params.conversationId,
      title
    });
    if (!conversation) return res.status(404).json({ error: "Conversation not found." });
    return res.json({ ok: true, conversation });
  } catch (error) {
    return safeFailure(res, error, "conversation rename");
  }
});

router.delete("/:conversationId", async (req, res) => {
  if (!validId(req.params.conversationId)) {
    return res.status(400).json({ error: "A valid conversation ID is required." });
  }
  try {
    const deleted = await deleteConversation({
      userId: req.user.id,
      conversationId: req.params.conversationId
    });
    if (!deleted) return res.status(404).json({ error: "Conversation not found." });
    return res.json({ ok: true, deleted: true });
  } catch (error) {
    return safeFailure(res, error, "conversation delete");
  }
});

export default router;
