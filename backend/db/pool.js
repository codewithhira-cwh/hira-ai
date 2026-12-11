import pg from "pg";

const { Pool } = pg;
const databaseUrl = process.env.DATABASE_URL?.trim();

const poolOptions = {
  max: Math.min(Math.max(Number(process.env.DB_POOL_MAX) || 10, 1), 20),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000
};

if (databaseUrl) {
  poolOptions.connectionString = databaseUrl;
  if (process.env.NODE_ENV === "production") {
    poolOptions.ssl = {
      rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== "false"
    };
  } else if (process.env.PGSSLMODE === "disable") {
    poolOptions.ssl = false;
  }
}

export const pool = databaseUrl ? new Pool(poolOptions) : null;

pool?.on("error", (error) => {
  console.error("[HIRA AI database] Idle client error:", error.message);
});

export function isDatabaseConfigured() {
  return Boolean(pool);
}

export async function checkDatabaseConnection() {
  if (!pool) return { ok: false, configured: false };
  try {
    await pool.query("SELECT 1");
    return { ok: true, configured: true };
  } catch (error) {
    console.error("[HIRA AI database] Connection check failed:", error.message);
    return { ok: false, configured: true };
  }
}
