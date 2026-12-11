import { Router } from "express";
import {
  createUserMemory, listUserMemories, updateUserMemory, deleteUserMemory,
  getUserMemorySettings, setUserMemoryEnabled
} from "../db/repositories.js";
import { requireAuth, requireSameOrigin } from "../middleware/require-auth.js";

const router = Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
router.use(requireSameOrigin, requireAuth);

function failure(res, error) {
  if (error.code === "MEMORY_LIMIT") return res.status(409).json({ error: error.message });
  console.error("[HIRA AI memory]", error.message);
  return res.status(503).json({ error: "Memory could not be loaded or saved. Check database setup." });
}

router.get("/", async (req, res) => {
  try {
    const [settings, memories] = await Promise.all([
      getUserMemorySettings({ userId: req.user.id }),
      listUserMemories({ userId: req.user.id })
    ]);
    if (!settings) return res.status(404).json({ error: "Account not found." });
    return res.set("Cache-Control", "no-store").json({ ok: true, enabled: settings.enabled, memories });
  } catch (error) { return failure(res, error); }
});

router.patch("/settings", async (req, res) => {
  if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "enabled must be true or false." });
  try {
    const settings = await setUserMemoryEnabled({ userId: req.user.id, enabled: req.body.enabled });
    if (!settings) return res.status(404).json({ error: "Account not found." });
    return res.json({ ok: true, ...settings });
  } catch (error) { return failure(res, error); }
});

router.post("/", async (req, res) => {
  const { content, category = "general", projectName = null } = req.body || {};
  if (typeof content !== "string" || !content.trim() || content.length > 500 ||
      !["general", "preference", "project"].includes(category) ||
      (category === "project" && (typeof projectName !== "string" || !projectName.trim() || projectName.trim().length > 80)) ||
      (category !== "project" && projectName !== null && projectName !== "")) {
    return res.status(400).json({ error: "Memory must be 1–500 characters. Project memories also require a project name (max 80 characters)." });
  }
  try {
    const memory = await createUserMemory({ userId: req.user.id, content, category, projectName });
    return res.status(201).json({ ok: true, memory });
  } catch (error) { return failure(res, error); }
});

router.patch("/:memoryId", async (req, res) => {
  if (!UUID_PATTERN.test(req.params.memoryId)) return res.status(400).json({ error: "A valid memory ID is required." });
  const { content, category = "general", projectName = null, active = true } = req.body || {};
  if (typeof content !== "string" || !content.trim() || content.length > 500 ||
      !["general", "preference", "project"].includes(category) || typeof active !== "boolean" ||
      (category === "project" && (typeof projectName !== "string" || !projectName.trim() || projectName.trim().length > 80)) ||
      (category !== "project" && projectName !== null && projectName !== "")) {
    return res.status(400).json({ error: "Provide valid content, category, active state, and a project name for project memories." });
  }
  try {
    const memory = await updateUserMemory({ userId: req.user.id, memoryId: req.params.memoryId, content, category, projectName, active });
    if (!memory) return res.status(404).json({ error: "Memory not found." });
    return res.json({ ok: true, memory });
  } catch (error) { return failure(res, error); }
});

router.delete("/:memoryId", async (req, res) => {
  if (!UUID_PATTERN.test(req.params.memoryId)) return res.status(400).json({ error: "A valid memory ID is required." });
  try {
    const deleted = await deleteUserMemory({ userId: req.user.id, memoryId: req.params.memoryId });
    if (!deleted) return res.status(404).json({ error: "Memory not found." });
    return res.json({ ok: true, deleted: true });
  } catch (error) { return failure(res, error); }
});

export default router;
