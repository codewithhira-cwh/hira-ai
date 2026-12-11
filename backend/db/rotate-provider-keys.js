import "dotenv/config";
import { pool } from "./pool.js";
import { decryptProviderSecret, encryptProviderSecret } from "../services/provider-vault.js";

async function rotateProviderCredentials() {
  if (!pool) throw new Error("DATABASE_URL is required for provider credential rotation.");

  const client = await pool.connect();
  let changed = 0;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1, $2)", [734222, 1]);
    const result = await client.query(
      `SELECT id, user_id, encrypted_secret, nonce, auth_tag, key_version
       FROM user_provider_credentials
       ORDER BY user_id, provider_id
       FOR UPDATE`
    );

    for (const row of result.rows) {
      const plaintext = decryptProviderSecret(row, row.user_id);
      const encrypted = encryptProviderSecret(plaintext, row.user_id);
      if (encrypted.keyVersion === row.key_version) continue;
      await client.query(
        `UPDATE user_provider_credentials
         SET encrypted_secret = $1, nonce = $2, auth_tag = $3, key_version = $4, updated_at = NOW()
         WHERE id = $5`,
        [encrypted.ciphertext, encrypted.nonce, encrypted.authTag, encrypted.keyVersion, row.id]
      );
      changed += 1;
    }

    await client.query("COMMIT");
    console.log(`[HIRA AI vault] Key rotation complete. Re-encrypted ${changed} credential(s).`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

rotateProviderCredentials().catch((error) => {
  console.error("[HIRA AI vault rotation]", error.message);
  process.exitCode = 1;
});
