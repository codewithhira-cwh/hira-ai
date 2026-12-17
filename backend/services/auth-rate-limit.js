import { createHash } from "node:crypto";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;
const CLEANUP_INTERVAL = 500;

export function createAuthRateLimiter({ query, now = Date.now } = {}) {
  if (typeof query !== "function") throw new TypeError("A database query function is required.");
  let requestsSinceCleanup = 0;

  return async function authRateLimit(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const bucketKey = createHash("sha256").update(String(ip)).digest("hex");
    const currentTime = now();
    const expiresAt = new Date(Math.floor(currentTime / WINDOW_MS) * WINDOW_MS + WINDOW_MS);

    try {
      const sql = [
        "INSERT INTO auth_rate_limits (bucket_key, window_started_at, request_count, expires_at)",
        "VALUES ($1, to_timestamp($2 / 1000.0), 1, $3)",
        "ON CONFLICT (bucket_key) DO UPDATE SET",
        "window_started_at = CASE WHEN auth_rate_limits.expires_at <= to_timestamp($2 / 1000.0) THEN EXCLUDED.window_started_at ELSE auth_rate_limits.window_started_at END,",
        "request_count = CASE WHEN auth_rate_limits.expires_at <= to_timestamp($2 / 1000.0) THEN 1 ELSE auth_rate_limits.request_count + 1 END,",
        "expires_at = CASE WHEN auth_rate_limits.expires_at <= to_timestamp($2 / 1000.0) THEN EXCLUDED.expires_at ELSE auth_rate_limits.expires_at END",
        "RETURNING request_count, expires_at"
      ].join(" ");
      const result = await query(sql, [bucketKey, currentTime, expiresAt]);
      const bucket = result.rows[0];
      if (!bucket) throw new Error("Rate-limit query returned no bucket.");

      requestsSinceCleanup += 1;
      if (requestsSinceCleanup >= CLEANUP_INTERVAL) {
        requestsSinceCleanup = 0;
        try { await query("DELETE FROM auth_rate_limits WHERE expires_at <= NOW()"); } catch {}
      }

      if (Number(bucket.request_count) > MAX_ATTEMPTS) {
        const retryAfter = Math.max(1, Math.ceil((new Date(bucket.expires_at).getTime() - currentTime) / 1000));
        res.set("Retry-After", String(retryAfter));
        return res.status(429).json({ error: "Too many authentication attempts. Try again after the rate limit window." });
      }
      return next();
    } catch (error) {
      console.error("[HIRA AI auth rate limit] Database check failed:", error.message);
      return res.status(503).json({ error: "Authentication is temporarily unavailable. Please try again." });
    }
  };
}
