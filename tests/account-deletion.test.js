import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash, randomBytes, randomUUID, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { access, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// The dedicated CI step runs this against PostgreSQL after all migrations.
test("account deletion requires re-authentication and removes account, sessions, and all file versions", {
  skip: !process.env.DATABASE_URL
}, async () => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), "hira-ai-account-delete-"));
  const previousStorageDir = process.env.FILE_STORAGE_DIR;
  process.env.FILE_STORAGE_DIR = storageDir;

  const [{ default: app }, { pool }, { listUserFileStorageKeys }, { removeStoredUpload }] = await Promise.all([
    import("../backend/server.js"),
    import("../backend/db/pool.js"),
    import("../backend/db/repositories.js"),
    import("../backend/services/file-storage.js")
  ]);

  const server = createServer(app);
  const userId = randomUUID();
  const sessionToken = randomBytes(32).toString("base64url");
  const secondSessionToken = randomBytes(32).toString("base64url");
  const password = "Test-only-account-password-123!";
  const salt = randomBytes(16);
  const scrypt = promisify(scryptCallback);
  const derived = await scrypt(password, salt, 64, {
    N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024
  });
  const passwordHash = `scrypt$16384$8$1$${salt.toString("hex")}$${Buffer.from(derived).toString("hex")}`;
  const hashToken = (value) => createHash("sha256").update(value).digest("hex");
  const cookie = `hira_session=${sessionToken}`;
  let serverStarted = false;
  let knownStorageKeys = [];

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    serverStarted = true;
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    await pool.query(
      "INSERT INTO users(id,email,password_hash,display_name) VALUES($1,$2,$3,$4)",
      [userId, `account-delete-${userId}@example.test`, passwordHash, "Account Deletion Test"]
    );
    await pool.query(
      "INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '1 hour'),($4,$2,$5,NOW()+INTERVAL '1 hour')",
      [randomUUID(), userId, hashToken(sessionToken), randomUUID(), hashToken(secondSessionToken)]
    );

    const rejectedConfirmation = await fetch(`${baseUrl}/api/auth/account`, {
      method: "DELETE",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ password, confirmation: "DELETE" })
    });
    assert.equal(rejectedConfirmation.status, 400);

    const rejectedPassword = await fetch(`${baseUrl}/api/auth/account`, {
      method: "DELETE",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ password: "incorrect-password", confirmation: "DELETE MY ACCOUNT" })
    });
    assert.equal(rejectedPassword.status, 400);

    const afterRejectedAttempts = await pool.query(
      "SELECT (SELECT count(*) FROM users WHERE id=$1)::int AS users, (SELECT count(*) FROM sessions WHERE user_id=$1)::int AS sessions",
      [userId]
    );
    assert.equal(afterRejectedAttempts.rows[0].users, 1);
    assert.equal(afterRejectedAttempts.rows[0].sessions, 2);

    // Create a real uploaded file and a replacement so cleanup must include
    // both the current storage object and its historical version.
    const firstUpload = new FormData();
    firstUpload.append("file", new Blob(["first private version"], { type: "text/plain" }), "private-notes.txt");
    const firstResponse = await fetch(`${baseUrl}/api/files`, {
      method: "POST",
      headers: { cookie },
      body: firstUpload
    });
    const firstBody = await firstResponse.json();
    assert.equal(firstResponse.status, 201, JSON.stringify(firstBody));
    const fileId = firstBody.file.id;

    const replacement = new FormData();
    replacement.append("file", new Blob(["second private version"], { type: "text/plain" }), "private-notes-v2.txt");
    const replacementResponse = await fetch(`${baseUrl}/api/files/${fileId}/versions`, {
      method: "POST",
      headers: { cookie },
      body: replacement
    });
    const replacementBody = await replacementResponse.json();
    assert.equal(replacementResponse.status, 201, JSON.stringify(replacementBody));

    knownStorageKeys = await listUserFileStorageKeys({ userId });
    assert.equal(knownStorageKeys.length, 2);
    for (const key of knownStorageKeys) {
      await access(path.join(storageDir, key));
    }

    const deletion = await fetch(`${baseUrl}/api/auth/account`, {
      method: "DELETE",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ password, confirmation: "DELETE MY ACCOUNT" })
    });
    const deletionBody = await deletion.json();
    assert.equal(deletion.status, 200, JSON.stringify(deletionBody));
    assert.equal(deletionBody.accountDeleted, true);
    assert.equal(deletionBody.associatedDataDeleted, true);
    assert.match(deletion.headers.get("set-cookie") || "", /hira_session=;/);

    const remaining = await pool.query(
      "SELECT (SELECT count(*) FROM users WHERE id=$1)::int AS users, (SELECT count(*) FROM sessions WHERE user_id=$1)::int AS sessions",
      [userId]
    );
    assert.equal(remaining.rows[0].users, 0);
    assert.equal(remaining.rows[0].sessions, 0);

    for (const key of knownStorageKeys) {
      await assert.rejects(access(path.join(storageDir, key)), { code: "ENOENT" });
    }

    const reusedSession = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { cookie }
    });
    assert.equal(reusedSession.status, 401);
  } finally {
    if (serverStarted) {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
    if (pool) {
      await pool.query("DELETE FROM users WHERE id=$1", [userId]).catch(() => {});
      await Promise.allSettled(knownStorageKeys.map(removeStoredUpload));
      await pool.end();
    }
    if (previousStorageDir === undefined) delete process.env.FILE_STORAGE_DIR;
    else process.env.FILE_STORAGE_DIR = previousStorageDir;
    await rm(storageDir, { recursive: true, force: true });
  }
});
