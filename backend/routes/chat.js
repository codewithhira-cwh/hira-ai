import { Router } from "express";

const router = Router();

// This endpoint stays disabled until a server-side AI provider is configured.
router.post("/", (_req, res) => {
  res.status(501).json({
    error: "AI provider is not configured yet.",
    nextStep: "Implement a server-side provider adapter before enabling chat."
  });
});

export default router;
