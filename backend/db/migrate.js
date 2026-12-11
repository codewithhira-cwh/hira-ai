import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readdir, readFile } from "node:fs/promises";
import { pool } from "./pool.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(currentDir, "../../database/migrations");
const LOCK_NAMESPACE = 734221;
const LOCK_ID = 1;

async function runMigrations() {
  if (!pool) {
    throw new Error("DATABASE_URL is required to run database migrations.");
  }

  const client = await pool.connect();
  let lockAcquired = false;

  try {
    await client.query("SELECT pg_advisory_lock($1, $2)", [LOCK_NAMESPACE, LOCK_ID]);
    lockAcquired = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id BIGSERIAL PRIMARY KEY,
        filename TEXT NOT NULL UNIQUE,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const filenames = (await readdir(migrationsDir))
      .filter((filename) => /^\d{3}_[a-z0-9_-]+\.sql$/.test(filename))
      .sort();

    for (const filename of filenames) {
      const alreadyApplied = await client.query(
        "SELECT 1 FROM schema_migrations WHERE filename = $1",
        [filename]
      );
      if (alreadyApplied.rowCount > 0) {
        console.log(`[HIRA AI migrations] Already applied: ${filename}`);
        continue;
      }

      const sql = await readFile(path.join(migrationsDir, filename), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (filename) VALUES ($1)",
          [filename]
        );
        await client.query("COMMIT");
        console.log(`[HIRA AI migrations] Applied: ${filename}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw new Error(`Migration failed (${filename}): ${error.message}`, { cause: error });
      }
    }

    console.log("[HIRA AI migrations] Complete.");
  } finally {
    if (lockAcquired) {
      try {
        await client.query("SELECT pg_advisory_unlock($1, $2)", [LOCK_NAMESPACE, LOCK_ID]);
      } catch (error) {
        console.error("[HIRA AI migrations] Could not release advisory lock:", error.message);
      }
    }
    client.release();
    await pool.end();
  }
}

runMigrations().catch((error) => {
  console.error("[HIRA AI migrations]", error.message);
  process.exitCode = 1;
});
