import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// The dedicated CI step supplies DATABASE_URL after applying all migrations.
// The ordinary local test suite can run without a database and skips this test.
test("private-file regressions: collections route, replacement extension, and historical storage keys", {
  skip: !process.env.DATABASE_URL
}, async () => {
  const storageDir = await mkdtemp(path.join(os.tmpdir(), "hira-ai-file-regression-"));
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
  const tokenHash = createHash("sha256").update(sessionToken).digest("hex");
  let serverStarted = false;
  let knownStorageKeys = [];

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    serverStarted = true;
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const cookie = `hira_session=${sessionToken}`;

    await pool.query(
      "INSERT INTO users(id,email,password_hash,display_name) VALUES($1,$2,$3,$4)",
      [userId, `file-regression-${userId}@example.test`, "test-only-placeholder", "File Regression Test"]
    );
    await pool.query(
      "INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '1 hour')",
      [randomUUID(), userId, tokenHash]
    );

    // This static route appears after the dynamic file-ID route in files.js.
    // It must still resolve as a collection endpoint, not as a file ID.
    const collectionsResponse = await fetch(`${baseUrl}/api/files/collections`, {
      headers: { cookie }
    });
    assert.equal(collectionsResponse.status, 200);
    assert.deepEqual((await collectionsResponse.json()).collections, []);

    const firstUpload = new FormData();
    firstUpload.append("file", new Blob(["first version content"], { type: "text/plain" }), "notes.txt");
    const firstResponse = await fetch(`${baseUrl}/api/files`, {
      method: "POST",
      headers: { cookie },
      body: firstUpload
    });
    const firstBody = await firstResponse.json();
    assert.equal(firstResponse.status, 201, JSON.stringify(firstBody));
    const fileId = firstBody.file.id;

    const initialKeys = await listUserFileStorageKeys({ userId });
    assert.equal(initialKeys.length, 1);
    knownStorageKeys = [...initialKeys];

    // A normal .txt extension must be recognized and accepted for a replacement.
    const replacement = new FormData();
    replacement.append("file", new Blob(["second version content"], { type: "text/plain" }), "notes-v2.txt");
    const replacementResponse = await fetch(`${baseUrl}/api/files/${fileId}/versions`, {
      method: "POST",
      headers: { cookie },
      body: replacement
    });
    const replacementBody = await replacementResponse.json();
    assert.equal(replacementResponse.status, 201, JSON.stringify(replacementBody));

    const allKeys = await listUserFileStorageKeys({ userId });
    assert.equal(allKeys.length, 2);
    assert.ok(initialKeys.every((key) => allKeys.includes(key)));
    assert.equal(new Set(allKeys).size, 2);
    knownStorageKeys = [...allKeys];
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
