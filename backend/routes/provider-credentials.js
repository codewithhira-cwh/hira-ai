import { Router } from "express";
import { randomUUID } from "node:crypto";
import { requireAuth, requireSameOrigin } from "../middleware/require-auth.js";
import {
  listUserProviderCredentials,
  saveUserProviderCredential,
  deleteUserProviderCredential
} from "../db/repositories.js";
import { encryptProviderSecret } from "../services/provider-vault.js";

const router = Router();
router.use(requireSameOrigin);
router.use(requireAuth);

function validProviderId(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{1,63}$/.test(value);
}

router.get("/", async (req, res) => {
  try {
    const credentials = await listUserProviderCredentials({ userId: req.user.id });
    return res.set("Cache-Control", "no-store").json({ ok: true, credentials });
  } catch (error) {
    console.error("[HIRA AI provider vault]", error.message);
    return res.status(503).json({ error: "Provider credentials are unavailable." });
  }
});

router.put("/:providerId", async (req, res) => {
  const { displayName, apiKey } = req.body || {};
  if (!validProviderId(req.params.providerId) ||
      typeof displayName !== "string" || !displayName.trim() || displayName.trim().length > 80 ||
      typeof apiKey !== "string" || apiKey.length < 8 || apiKey.length > 4096 ||
      /[\r\n\0]/.test(apiKey)) {
    return res.status(400).json({ error: "Provide a valid provider ID, display name, and API credential." });
  }
  try {
    const encrypted = encryptProviderSecret(apiKey, req.user.id);
    const credential = await saveUserProviderCredential({
      id: randomUUID(),
      userId: req.user.id,
      providerId: req.params.providerId,
      displayName: displayName.trim(),
      ...encrypted
    });
    return res.status(200).json({ ok: true, credential });
  } catch (error) {
    if (error.code === "VAULT_NOT_CONFIGURED") {
      return res.status(503).json({ error: "Encrypted credential storage has not been enabled by the server administrator." });
    }
    console.error("[HIRA AI provider vault]", error.message);
    return res.status(503).json({ error: "The provider credential could not be saved." });
  }
});

router.delete("/:providerId", async (req, res) => {
  if (!validProviderId(req.params.providerId)) {
    return res.status(400).json({ error: "A valid provider ID is required." });
  }
  try {
    const deleted = await deleteUserProviderCredential({
      userId: req.user.id,
      providerId: req.params.providerId
    });
    if (!deleted) return res.status(404).json({ error: "Provider credential not found." });
    return res.json({ ok: true, deleted: true });
  } catch (error) {
    console.error("[HIRA AI provider vault]", error.message);
    return res.status(503).json({ error: "The provider credential could not be deleted." });
  }
});

export default router;
