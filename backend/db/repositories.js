import { randomUUID } from "node:crypto";
import { pool } from "./pool.js";

function requireDatabase() {
  if (!pool) {
    const error = new Error("Database is not configured.");
    error.code = "DATABASE_NOT_CONFIGURED";
    throw error;
  }
  return pool;
}

function safeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    emailVerifiedAt: row.email_verified_at,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export async function createUser({ email, passwordHash, displayName = "" }) {
  const db = requireDatabase();
  if (typeof email !== "string" || !email.trim() ||
      typeof passwordHash !== "string" || !passwordHash ||
      typeof displayName !== "string") {
    throw new TypeError("Valid email, password hash, and display name are required.");
  }

  const result = await db.query(
    `INSERT INTO users (id, email, password_hash, display_name)
     VALUES ($1, $2, $3, $4)
     RETURNING id, email, display_name, email_verified_at, status, created_at, updated_at`,
    [randomUUID(), email.trim().toLowerCase(), passwordHash, displayName.trim()]
  );
  return safeUser(result.rows[0]);
}

export async function findUserByEmail(email) {
  const db = requireDatabase();
  if (typeof email !== "string" || !email.trim()) return null;
  const result = await db.query(
    `SELECT id, email, password_hash, display_name, email_verified_at,
            status, created_at, updated_at
     FROM users WHERE email_normalized = lower(trim($1)) LIMIT 1`,
    [email]
  );
  if (!result.rows[0]) return null;
  return { ...safeUser(result.rows[0]), passwordHash: result.rows[0].password_hash };
}

export async function createSession({ userId, tokenHash, expiresAt }) {
  const db = requireDatabase();
  if (!userId || typeof tokenHash !== "string" || !/^[a-f0-9]{64}$/i.test(tokenHash) || !expiresAt) {
    throw new TypeError("A user ID, SHA-256 token hash, and expiry are required.");
  }
  const result = await db.query(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)
     RETURNING id, user_id, expires_at, created_at`,
    [randomUUID(), userId, tokenHash.toLowerCase(), expiresAt]
  );
  return result.rows[0];
}

export async function findActiveSession(tokenHash) {
  const db = requireDatabase();
  if (typeof tokenHash !== "string" || !/^[a-f0-9]{64}$/i.test(tokenHash)) return null;
  const result = await db.query(
    `SELECT s.id, s.user_id, s.expires_at, u.email, u.display_name, u.status, u.email_verified_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL
       AND s.expires_at > NOW() AND u.status = 'active'
     LIMIT 1`,
    [tokenHash.toLowerCase()]
  );
  return result.rows[0] || null;
}

export async function revokeSession(tokenHash) {
  const db = requireDatabase();
  if (typeof tokenHash !== "string" || !/^[a-f0-9]{64}$/i.test(tokenHash)) return false;
  const result = await db.query(
    "UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL",
    [tokenHash.toLowerCase()]
  );
  return result.rowCount > 0;
}

export async function createConversation({ userId, title = "New conversation" }) {
  const db = requireDatabase();
  if (!userId || typeof title !== "string") throw new TypeError("User ID and title are required.");
  const result = await db.query(
    `INSERT INTO conversations (id, user_id, title)
     VALUES ($1, $2, $3)
     RETURNING id, user_id, title, created_at, updated_at, archived_at`,
    [randomUUID(), userId, title.trim().slice(0, 160) || "New conversation"]
  );
  return result.rows[0];
}

export async function listConversations({ userId, limit = 30, offset = 0, search = "" }) {
  const db = requireDatabase();
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 30, 1), 101);
  const safeOffset = Math.max(Number.parseInt(offset, 10) || 0, 0);
  const safeSearch = typeof search === "string" ? search.trim().slice(0, 100) : "";
  const result = await db.query(
    `SELECT c.id, c.user_id, c.title, c.created_at, c.updated_at, c.archived_at
     FROM conversations c
     WHERE c.user_id = $1 AND c.archived_at IS NULL
       AND ($4::text = '' OR c.title ILIKE '%' || $4 || '%'
         OR EXISTS (
           SELECT 1 FROM messages m
           WHERE m.conversation_id = c.id AND m.user_id = c.user_id
             AND m.content ILIKE '%' || $4 || '%'
         ))
     ORDER BY c.updated_at DESC
     LIMIT $2 OFFSET $3`,
    [userId, safeLimit, safeOffset, safeSearch]
  );
  return result.rows;
}

export async function listMessages({ userId, conversationId, limit = 50, before, beforeId }) {
  const db = requireDatabase();
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 200);
  const result = await db.query(
    `SELECT m.id, m.conversation_id, m.role, m.content, m.model, m.metadata, m.created_at
     FROM messages m
     JOIN conversations c ON c.id = m.conversation_id AND c.user_id = m.user_id
     WHERE m.user_id = $1 AND m.conversation_id = $2
       AND ($3::timestamptz IS NULL OR (m.created_at, m.id) < ($3::timestamptz, $4::uuid))
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT $5`,
    [userId, conversationId, before || null, beforeId || null, safeLimit + 1]
  );
  return result.rows.reverse();
}

export async function appendMessage({ userId, conversationId, role, content, model = null, metadata = {} }) {
  const db = requireDatabase();
  if (!userId || !conversationId || !["system", "user", "assistant"].includes(role) ||
      typeof content !== "string" || !content.trim() || content.length > 100_000 ||
      !metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new TypeError("Valid owner, conversation, role, content, and metadata are required.");
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO messages (id, conversation_id, user_id, role, content, model, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING id, conversation_id, role, content, model, metadata, created_at`,
      [randomUUID(), conversationId, userId, role, content, model, JSON.stringify(metadata)]
    );
    await client.query(
      "UPDATE conversations SET updated_at = NOW() WHERE id = $1 AND user_id = $2",
      [conversationId, userId]
    );
    await client.query("COMMIT");
    return inserted.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function reviseMessage({ userId, conversationId, messageId, content }) {
  const db = requireDatabase();
  if (!userId || !conversationId || !messageId || typeof content !== "string" || !content.trim() || content.length > 100_000) {
    throw new TypeError("A valid owner, conversation, message, and content are required.");
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(
      `UPDATE messages SET content = $4
       WHERE id = $1 AND conversation_id = $2 AND user_id = $3 AND role = 'user'
       RETURNING id, conversation_id, role, content, model, metadata, created_at`,
      [messageId, conversationId, userId, content.trim()]
    );
    if (!updated.rows[0]) {
      await client.query("ROLLBACK");
      return null;
    }
    const target = updated.rows[0];
    await client.query(
      `DELETE FROM messages WHERE conversation_id = $1 AND user_id = $2
       AND (created_at > $3 OR (created_at = $3 AND id > $4))`,
      [conversationId, userId, target.created_at, messageId]
    );
    await client.query("UPDATE conversations SET updated_at = NOW() WHERE id = $1 AND user_id = $2", [conversationId, userId]);
    await client.query("COMMIT");
    return target;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteConversation({ userId, conversationId }) {
  const db = requireDatabase();
  const result = await db.query(
    "DELETE FROM conversations WHERE id = $1 AND user_id = $2",
    [conversationId, userId]
  );
  return result.rowCount > 0;
}

export async function getConversation({ userId, conversationId }) {
  const db = requireDatabase();
  const result = await db.query(
    `SELECT id, user_id, title, created_at, updated_at, archived_at
     FROM conversations
     WHERE id = $1 AND user_id = $2 AND archived_at IS NULL
     LIMIT 1`,
    [conversationId, userId]
  );
  return result.rows[0] || null;
}

export async function renameConversation({ userId, conversationId, title }) {
  const db = requireDatabase();
  if (typeof title !== "string" || !title.trim()) {
    throw new TypeError("A non-empty conversation title is required.");
  }
  const result = await db.query(
    `UPDATE conversations
     SET title = $3
     WHERE id = $1 AND user_id = $2 AND archived_at IS NULL
     RETURNING id, user_id, title, created_at, updated_at, archived_at`,
    [conversationId, userId, title.trim().slice(0, 160)]
  );
  return result.rows[0] || null;
}



const TOKEN_TABLES = Object.freeze({
  verification: "email_verification_tokens",
  "password-reset": "password_reset_tokens"
});

export async function createOneTimeToken({ kind, userId, tokenHash, expiresAt }) {
  const db = requireDatabase();
  const table = TOKEN_TABLES[kind];
  if (!table || !userId || typeof tokenHash !== "string" || !/^[a-f0-9]{64}$/i.test(tokenHash) || !expiresAt) {
    throw new TypeError("A valid token kind, user, hash, and expiry are required.");
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(`UPDATE ${table} SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [userId]);
    await client.query(`INSERT INTO ${table} (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)`, [randomUUID(), userId, tokenHash.toLowerCase(), expiresAt]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function consumeEmailVerificationToken(tokenHash) {
  const db = requireDatabase();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT id, user_id FROM email_verification_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() FOR UPDATE",
      [tokenHash]
    );
    if (!found.rows[0]) { await client.query("ROLLBACK"); return false; }
    await client.query("UPDATE email_verification_tokens SET used_at = NOW() WHERE id = $1", [found.rows[0].id]);
    await client.query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = $1", [found.rows[0].user_id]);
    await client.query("UPDATE email_verification_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL", [found.rows[0].user_id]);
    await client.query("COMMIT");
    return true;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function consumePasswordResetToken({ tokenHash, passwordHash }) {
  const db = requireDatabase();
  if (typeof passwordHash !== "string" || !passwordHash.startsWith("scrypt$")) throw new TypeError("A valid password hash is required.");
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      "SELECT id, user_id FROM password_reset_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() FOR UPDATE",
      [tokenHash]
    );
    if (!found.rows[0]) { await client.query("ROLLBACK"); return false; }
    const { id, user_id: userId } = found.rows[0];
    await client.query("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1", [id]);
    await client.query("UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL", [userId]);
    await client.query("UPDATE users SET password_hash = $2 WHERE id = $1", [userId, passwordHash]);
    await client.query("UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL", [userId]);
    await client.query("COMMIT");
    return true;
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}


export async function updateUserProfile({ userId, displayName }) {
  const db = requireDatabase();
  if (!userId || typeof displayName !== "string" || !displayName.trim() || displayName.trim().length > 80) {
    throw new TypeError("A valid user ID and display name are required.");
  }
  const result = await db.query(
    `UPDATE users SET display_name = $2
     WHERE id = $1 AND status = 'active'
     RETURNING id, email, display_name, email_verified_at, status, created_at, updated_at`,
    [userId, displayName.trim()]
  );
  return safeUser(result.rows[0]);
}

export async function updatePasswordAndRevokeSessions({ userId, passwordHash }) {
  const db = requireDatabase();
  if (!userId || typeof passwordHash !== "string" || !passwordHash.startsWith("scrypt$")) {
    throw new TypeError("A valid user ID and password hash are required.");
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(
      "UPDATE users SET password_hash = $2 WHERE id = $1 AND status = 'active' RETURNING id",
      [userId, passwordHash]
    );
    if (!updated.rows[0]) { await client.query("ROLLBACK"); return false; }
    await client.query("UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL", [userId]);
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}


export async function exportUserData({ userId }) {
  const db = requireDatabase();
  const userResult = await db.query(
    `SELECT id, email, display_name, email_verified_at, status, created_at, updated_at
     FROM users WHERE id = $1 AND status = 'active' LIMIT 1`,
    [userId]
  );
  if (!userResult.rows[0]) return null;
  const conversations = await db.query(
    `SELECT id, title, created_at, updated_at, archived_at
     FROM conversations WHERE user_id = $1 ORDER BY created_at ASC`,
    [userId]
  );
  const messages = await db.query(
    `SELECT id, conversation_id, role, content, model, metadata, created_at
     FROM messages WHERE user_id = $1 ORDER BY created_at ASC, id ASC`,
    [userId]
  );
  const memories = await db.query(
    `SELECT id, content, category, project_name, active, created_at, updated_at
     FROM user_memories WHERE user_id = $1 ORDER BY created_at ASC`,
    [userId]
  );
  const files = await db.query(
    `SELECT id, original_name, mime_type, file_size, sha256, created_at
     FROM user_files WHERE user_id = $1 ORDER BY created_at ASC`,
    [userId]
  );
  return {
    exportedAt: new Date().toISOString(),
    format: "hira-ai-account-export-v3",
    user: safeUser(userResult.rows[0]),
    conversations: conversations.rows,
    messages: messages.rows,
    memories: memories.rows,
    files: files.rows
  };
}

export async function permanentlyDeleteUser({ userId }) {
  const db = requireDatabase();
  if (!userId) throw new TypeError("A user ID is required.");
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const deleted = await client.query(
      "DELETE FROM users WHERE id = $1 AND status = 'active' RETURNING id",
      [userId]
    );
    await client.query("COMMIT");
    return deleted.rowCount > 0;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}


export async function getUserMemorySettings({ userId }) {
  const db = requireDatabase();
  const result = await db.query("SELECT memory_enabled FROM users WHERE id = $1 AND status = 'active' LIMIT 1", [userId]);
  if (!result.rows[0]) return null;
  return { enabled: result.rows[0].memory_enabled === true };
}

export async function setUserMemoryEnabled({ userId, enabled }) {
  const db = requireDatabase();
  if (typeof enabled !== "boolean") throw new TypeError("Memory setting must be a boolean.");
  const result = await db.query(
    "UPDATE users SET memory_enabled = $2 WHERE id = $1 AND status = 'active' RETURNING memory_enabled",
    [userId, enabled]
  );
  return result.rows[0] ? { enabled: result.rows[0].memory_enabled === true } : null;
}

export async function listUserMemories({ userId }) {
  const db = requireDatabase();
  const result = await db.query(
    `SELECT id, content, category, active, created_at, updated_at
     FROM user_memories WHERE user_id = $1
     ORDER BY updated_at DESC LIMIT 20`,
    [userId]
  );
  return result.rows;
}

export async function listActiveUserMemories({ userId, projectName = null }) {
  const db = requireDatabase();
  const result = await db.query(
    `SELECT content, category, project_name FROM user_memories
     WHERE user_id = $1 AND active = TRUE
       AND (category <> 'project' OR project_name = $2)
     ORDER BY updated_at DESC LIMIT 20`,
    [userId, projectName]
  );
  return result.rows;
}

export async function createUserMemory({ userId, content, category = "general", projectName = null }) {
  const db = requireDatabase();
  const clean = typeof content === "string" ? content.trim() : "";
  const cleanProject = typeof projectName === "string" ? projectName.trim() : "";
  if (!userId || !clean || clean.length > 500 ||
      !["general", "preference", "project"].includes(category) ||
      (category === "project" && (!cleanProject || cleanProject.length > 80)) ||
      (category !== "project" && cleanProject)) {
    throw new TypeError("Memory content must be 1–500 characters with a valid category.");
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
    const count = await client.query(
      "SELECT COUNT(*)::int AS count, COALESCE(SUM(char_length(content)) FILTER (WHERE active = TRUE), 0)::int AS chars FROM user_memories WHERE user_id = $1",
      [userId]
    );
    if (count.rows[0].count >= 20 || count.rows[0].chars + clean.length > 4000) {
      const error = new Error("Memory limit reached. Keep up to 20 items and 4,000 active characters.");
      error.code = "MEMORY_LIMIT";
      throw error;
    }
    const result = await client.query(
      `INSERT INTO user_memories (id, user_id, content, category, project_name)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, content, category, project_name, active, created_at, updated_at`,
      [randomUUID(), userId, clean, category, cleanProject || null]
    );
    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function updateUserMemory({ userId, memoryId, content, category, projectName = null, active }) {
  const db = requireDatabase();
  const clean = typeof content === "string" ? content.trim() : "";
  const cleanProject = typeof projectName === "string" ? projectName.trim() : "";
  if (!userId || !memoryId || !clean || clean.length > 500 ||
      !["general", "preference", "project"].includes(category) || typeof active !== "boolean" ||
      (category === "project" && (!cleanProject || cleanProject.length > 80)) ||
      (category !== "project" && cleanProject)) {
    throw new TypeError("Valid memory content, category, and active state are required.");
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);
    const totals = await client.query(
      "SELECT COUNT(*) FILTER (WHERE active = TRUE)::int AS count, COALESCE(SUM(char_length(content)) FILTER (WHERE active = TRUE), 0)::int AS chars FROM user_memories WHERE user_id = $1 AND id <> $2",
      [userId, memoryId]
    );
    if (active && (totals.rows[0].count >= 20 || totals.rows[0].chars + clean.length > 4000)) {
      const error = new Error("Active memory is limited to 20 items and 4,000 total characters.");
      error.code = "MEMORY_LIMIT";
      throw error;
    }
    const result = await client.query(
      `UPDATE user_memories SET content = $3, category = $4, project_name = $5, active = $6
       WHERE id = $1 AND user_id = $2
       RETURNING id, content, category, project_name, active, created_at, updated_at`,
      [memoryId, userId, clean, category, cleanProject || null, active]
    );
    await client.query("COMMIT");
    return result.rows[0] || null;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

export async function deleteUserMemory({ userId, memoryId }) {
  const db = requireDatabase();
  const result = await db.query("DELETE FROM user_memories WHERE id = $1 AND user_id = $2", [memoryId, userId]);
  return result.rowCount > 0;
}

export async function listUserProviderCredentials({ userId }) {
  const db = requireDatabase();
  const result = await db.query(
    `SELECT provider_id, display_name, key_version, created_at, updated_at
     FROM user_provider_credentials
     WHERE user_id = $1 ORDER BY display_name ASC`,
    [userId]
  );
  return result.rows.map((row) => ({
    providerId: row.provider_id,
    displayName: row.display_name,
    keyVersion: row.key_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    configured: true
  }));
}

export async function saveUserProviderCredential({
  id, userId, providerId, displayName, ciphertext, nonce, authTag, keyVersion
}) {
  const db = requireDatabase();
  const result = await db.query(
    `INSERT INTO user_provider_credentials
       (id, user_id, provider_id, display_name, encrypted_secret, nonce, auth_tag, key_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (user_id, provider_id) DO UPDATE SET
       display_name = EXCLUDED.display_name,
       encrypted_secret = EXCLUDED.encrypted_secret,
       nonce = EXCLUDED.nonce,
       auth_tag = EXCLUDED.auth_tag,
       key_version = EXCLUDED.key_version
     RETURNING provider_id, display_name, key_version, created_at, updated_at`,
    [id, userId, providerId, displayName, ciphertext, nonce, authTag, keyVersion]
  );
  const row = result.rows[0];
  return {
    providerId: row.provider_id,
    displayName: row.display_name,
    keyVersion: row.key_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    configured: true
  };
}

export async function deleteUserProviderCredential({ userId, providerId }) {
  const db = requireDatabase();
  const result = await db.query(
    "DELETE FROM user_provider_credentials WHERE user_id = $1 AND provider_id = $2",
    [userId, providerId]
  );
  return result.rowCount > 0;
}



export async function getUserProviderCredential({ userId, providerId }) {
  const db = requireDatabase();
  const result = await db.query(
    `SELECT provider_id, encrypted_secret, nonce, auth_tag, key_version
     FROM user_provider_credentials WHERE user_id = $1 AND provider_id = $2`,
    [userId, providerId]
  );
  return result.rows[0] || null;
}


export async function createUserFile({ id, userId, originalName, storageKey, mimeType, fileSize, sha256 }) {
  const db=requireDatabase();
  if(!id||!userId||typeof originalName!=="string"||!originalName||typeof storageKey!=="string"||!/^[0-9a-f-]{36}[.](pdf|docx|txt)$/.test(storageKey)||!["application/pdf","application/vnd.openxmlformats-officedocument.wordprocessingml.document","text/plain"].includes(mimeType)||!Number.isInteger(fileSize)||fileSize<1||fileSize>10*1024*1024||typeof sha256!=="string"||!/^[a-f0-9]{64}$/.test(sha256))throw new TypeError("Valid private file metadata is required.");
  const client=await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[userId]);
    const duplicate=await client.query("SELECT file_id FROM user_file_versions WHERE user_id=$1 AND sha256=$2 LIMIT 1",[userId,sha256]);
    if(duplicate.rows[0]){
      await client.query("ROLLBACK");
      return {duplicate:true,existingFileId:duplicate.rows[0].file_id};
    }
    await client.query(
      `INSERT INTO user_files(id,user_id,original_name,storage_key,mime_type,file_size,sha256)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [id,userId,originalName.slice(0,180),storageKey,mimeType,fileSize,sha256]
    );
    const version=await client.query(
      `INSERT INTO user_file_versions(id,file_id,user_id,version_number,original_name,storage_key,mime_type,file_size,sha256)
       VALUES($1,$2,$3,1,$4,$5,$6,$7,$8)
       RETURNING id,file_id,version_number,original_name,mime_type,file_size,sha256,created_at`,
      [randomUUID(),id,userId,originalName.slice(0,180),storageKey,mimeType,fileSize,sha256]
    );
    const file=await client.query(
      `SELECT id,original_name,mime_type,file_size,sha256,created_at FROM user_files WHERE id=$1 AND user_id=$2`,
      [id,userId]
    );
    await client.query("COMMIT");
    return {duplicate:false,file:file.rows[0],version:version.rows[0]};
  } catch(error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
}

export async function addUserFileVersion({userId,fileId,originalName,storageKey,mimeType,fileSize,sha256}) {
  const db=requireDatabase();
  if(!userId||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(fileId||"")||
     typeof originalName!=="string"||!originalName||typeof storageKey!=="string"||!/^[0-9a-f-]{36}[.](pdf|docx|txt)$/.test(storageKey)||
     !["application/pdf","application/vnd.openxmlformats-officedocument.wordprocessingml.document","text/plain"].includes(mimeType)||
     !Number.isInteger(fileSize)||fileSize<1||fileSize>10*1024*1024||typeof sha256!=="string"||!/^[a-f0-9]{64}$/.test(sha256))
    throw new TypeError("Valid file version metadata is required.");
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[userId]);
    const owned=await client.query("SELECT id FROM user_files WHERE id=$1 AND user_id=$2 FOR UPDATE",[fileId,userId]);
    if(!owned.rows[0]){await client.query("ROLLBACK");return {notFound:true};}
    const duplicate=await client.query("SELECT file_id FROM user_file_versions WHERE user_id=$1 AND sha256=$2 LIMIT 1",[userId,sha256]);
    if(duplicate.rows[0]){
      await client.query("ROLLBACK");
      return {duplicate:true,existingFileId:duplicate.rows[0].file_id};
    }
    const number=await client.query("SELECT COALESCE(MAX(version_number),0)+1 AS next_version FROM user_file_versions WHERE file_id=$1 AND user_id=$2",[fileId,userId]);
    const versionNumber=Number(number.rows[0].next_version);
    const version=await client.query(
      `INSERT INTO user_file_versions(id,file_id,user_id,version_number,original_name,storage_key,mime_type,file_size,sha256)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id,file_id,version_number,original_name,mime_type,file_size,sha256,created_at`,
      [randomUUID(),fileId,userId,versionNumber,originalName.slice(0,180),storageKey,mimeType,fileSize,sha256]
    );
    const updated=await client.query(
      `UPDATE user_files SET original_name=$3,storage_key=$4,mime_type=$5,file_size=$6,sha256=$7,
         extraction_status='pending',extracted_text=NULL,extracted_chars=0,extracted_at=NULL
       WHERE id=$1 AND user_id=$2
       RETURNING id,original_name,mime_type,file_size,sha256,extraction_status,extracted_chars,collection_id,created_at`,
      [fileId,userId,originalName.slice(0,180),storageKey,mimeType,fileSize,sha256]
    );
    await client.query("DELETE FROM user_file_chunks WHERE file_id=$1 AND user_id=$2",[fileId,userId]);
    await client.query("COMMIT");
    return {duplicate:false,file:updated.rows[0],version:version.rows[0]};
  }catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
}

export async function listUserFileVersions({userId,fileId}) {
  const db=requireDatabase();
  const result=await db.query(
    `SELECT v.id,v.file_id,v.version_number,v.original_name,v.mime_type,v.file_size,v.sha256,
       v.extraction_status,v.extracted_chars,v.label,v.notes,v.is_pinned,v.created_at,(v.storage_key=f.storage_key) AS is_current
     FROM user_file_versions v
     JOIN user_files f ON f.id=v.file_id AND f.user_id=v.user_id
     WHERE v.file_id=$1 AND v.user_id=$2
     ORDER BY v.is_pinned DESC,v.version_number DESC`,
    [fileId,userId]
  );
  return result.rows;
}

export async function updateUserFileVersionAnnotations({userId,fileId,versionId,label,notes}) {
  const db=requireDatabase();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!userId||!uuid.test(fileId||"")||!uuid.test(versionId||""))
    throw new TypeError("A valid file and version ID are required.");
  const cleanLabel=typeof label==="string"?label.trim():null;
  const cleanNotes=typeof notes==="string"?notes.trim():null;
  if(cleanLabel!==null&&cleanLabel.length>80)throw new TypeError("Version label must be 80 characters or fewer.");
  if(cleanNotes!==null&&cleanNotes.length>1000)throw new TypeError("Version notes must be 1,000 characters or fewer.");
  const result=await db.query(
    `UPDATE user_file_versions SET label=$4,notes=$5
     WHERE id=$1 AND file_id=$2 AND user_id=$3
     RETURNING id,file_id,version_number,label,notes,created_at`,
    [versionId,fileId,userId,cleanLabel||null,cleanNotes||null]
  );
  return result.rows[0]||null;
}

export async function setUserFileVersionPinned({userId,fileId,versionId,isPinned}) {
  const db=requireDatabase();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!userId||!uuid.test(fileId||"")||!uuid.test(versionId||"")||typeof isPinned!=="boolean")
    throw new TypeError("A valid version and pin state are required.");
  const result=await db.query(
    `UPDATE user_file_versions SET is_pinned=$4
     WHERE id=$1 AND file_id=$2 AND user_id=$3
     RETURNING id,file_id,version_number,label,notes,is_pinned,created_at`,
    [versionId,fileId,userId,isPinned]
  );
  return result.rows[0]||null;
}

export async function getUserFileVersionComparison({userId,fileId,leftVersionId,rightVersionId}) {
  const db=requireDatabase();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!userId||!uuid.test(fileId||"")||!uuid.test(leftVersionId||"")||!uuid.test(rightVersionId||"")||leftVersionId===rightVersionId)
    throw new TypeError("Choose two different versions of this file.");
  const result=await db.query(
    `SELECT id,version_number,original_name,extraction_status,extracted_text,extracted_chars,created_at
     FROM user_file_versions
     WHERE user_id=$1 AND file_id=$2 AND id=ANY($3::uuid[])
     ORDER BY version_number ASC`,
    [userId,fileId,[leftVersionId,rightVersionId]]
  );
  if(result.rows.length!==2)return null;
  if(result.rows.some(row=>row.extraction_status!=="completed"||typeof row.extracted_text!=="string"))
    return {notExtracted:true};
  const byId=new Map(result.rows.map(row=>[row.id,row]));
  return {left:byId.get(leftVersionId),right:byId.get(rightVersionId)};
}

export async function getUserFileVersionTextPreview({userId,fileId,versionId,offset=0,limit=12000}) {
  const db=requireDatabase();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!userId||!uuid.test(fileId||"")||!uuid.test(versionId||"")||
     !Number.isInteger(offset)||offset<0||offset>200000||
     !Number.isInteger(limit)||limit<1||limit>12000)
    throw new TypeError("A valid version and bounded preview range are required.");
  const result=await db.query(
    `SELECT id,version_number,original_name,extracted_text,extracted_chars
     FROM user_file_versions
     WHERE id=$1 AND file_id=$2 AND user_id=$3
       AND extraction_status='completed' AND extracted_text IS NOT NULL
     LIMIT 1`,
    [versionId,fileId,userId]
  );
  const version=result.rows[0];
  if(!version)return null;
  return {
    id:version.id,
    version_number:version.version_number,
    original_name:version.original_name,
    extracted_chars:version.extracted_chars,
    offset,
    text:version.extracted_text.slice(offset,offset+limit),
    hasMore:offset+limit<version.extracted_text.length
  };
}

export async function restoreUserFileVersion({userId,fileId,versionId}) {
  const db=requireDatabase();
  if(!userId||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(fileId||"")||
     !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(versionId||""))
    throw new TypeError("A valid file and version ID are required.");
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[userId]);
    await client.query("SELECT id FROM user_files WHERE id=$1 AND user_id=$2 FOR UPDATE",[fileId,userId]);
    const restored=await client.query(
      `UPDATE user_files f SET original_name=v.original_name,storage_key=v.storage_key,
         mime_type=v.mime_type,file_size=v.file_size,sha256=v.sha256,
         extraction_status=v.extraction_status,extracted_text=v.extracted_text,
         extracted_chars=v.extracted_chars,extracted_at=v.extracted_at
       FROM user_file_versions v
       WHERE f.id=$1 AND f.user_id=$2 AND v.id=$3 AND v.file_id=f.id AND v.user_id=f.user_id
       RETURNING f.id,f.original_name,f.mime_type,f.file_size,f.sha256,
         f.extraction_status,f.extracted_chars,f.collection_id,f.created_at`,
      [fileId,userId,versionId]
    );
    if(!restored.rows[0]){await client.query("ROLLBACK");return null;}
    await client.query("DELETE FROM user_file_chunks WHERE file_id=$1 AND user_id=$2",[fileId,userId]);
    await client.query("COMMIT");
    return restored.rows[0];
  }catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
}
export async function renameUserFile({userId,fileId,originalName}) {
  const db=requireDatabase();
  if(!userId||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(fileId||"")||
     typeof originalName!=="string"||!originalName.trim()||originalName.length>180) {
    throw new TypeError("A valid file name and ID are required.");
  }
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const result=await client.query(
      `UPDATE user_files SET original_name=$3
       WHERE id=$1 AND user_id=$2
       RETURNING id,original_name,mime_type,file_size,sha256,extraction_status,extracted_chars,created_at`,
      [fileId,userId,originalName.trim()]
    );
    if(result.rows[0])await client.query(
      "UPDATE user_file_versions SET original_name=$3 WHERE file_id=$1 AND user_id=$2 AND storage_key=(SELECT storage_key FROM user_files WHERE id=$1 AND user_id=$2)",
      [fileId,userId,originalName.trim()]
    );
    await client.query("COMMIT");
    return result.rows[0]||null;
  }catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
}
export async function listUserFiles({userId,limit=25}) {
  const db=requireDatabase();const safeLimit=Math.min(Math.max(Number.parseInt(limit,10)||25,1),101);
  const result=await db.query(`SELECT id,original_name,mime_type,file_size,sha256,extraction_status,extracted_chars,collection_id,created_at FROM user_files WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2`,[userId,safeLimit]);return result.rows;
}

export async function browseUserFiles({userId,query="",collection="all",tag=null,cursor=null,limit=50}) {
  const db=requireDatabase();
  const cleanQuery=typeof query==="string"?query.trim().slice(0,200):"";
  const safeLimit=Math.min(Math.max(Number.parseInt(limit,10)||50,1),100);
  if(!userId||!["all","unsorted"].includes(collection)&&! /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(collection))
    throw new TypeError("A valid account and collection filter are required.");
  const collectionId=collection!=="all"&&collection!=="unsorted"?collection:null;
  const cleanTag=typeof tag==="string"&&tag.trim()?tag.trim().toLowerCase():null;
  if(cleanTag&&(cleanTag.length>32||! /^[a-z0-9][a-z0-9 _-]*$/.test(cleanTag)))throw new TypeError("Invalid tag filter.");
  let before=null;
  if(cursor){
    try{
      const decoded=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));
      if(!decoded||typeof decoded.createdAt!=="string"||Number.isNaN(Date.parse(decoded.createdAt))||
         typeof decoded.id!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(decoded.id))
        throw new Error("Invalid cursor");
      before=decoded;
    }catch{throw new TypeError("Invalid file pagination cursor.");}
  }
  const result=await db.query(
    `SELECT id,original_name,mime_type,file_size,sha256,extraction_status,extracted_chars,collection_id,tags,created_at,
       CASE WHEN $2::text='' THEN 0 ELSE ts_rank(search_vector,websearch_to_tsquery('simple',$2)) END AS search_rank
     FROM user_files
     WHERE user_id=$1
       AND ($2::text='' OR search_vector @@ websearch_to_tsquery('simple',$2))
       AND ($3::text='all' OR ($3::text='unsorted' AND collection_id IS NULL)
            OR ($3::text NOT IN ('all','unsorted') AND collection_id=$4::uuid))
       AND ($5::text IS NULL OR $5=ANY(tags))
       AND ($6::timestamptz IS NULL OR (created_at,id)<($6::timestamptz,$7::uuid))
     ORDER BY created_at DESC,id DESC
     LIMIT $8`,
    [userId,cleanQuery,collection,collectionId,cleanTag,before?.createdAt||null,before?.id||null,safeLimit+1]
  );
  const hasMore=result.rows.length>safeLimit;
  const files=result.rows.slice(0,safeLimit).map(({search_rank,...file})=>file);
  const last=files.at(-1);
  const nextCursor=hasMore&&last?Buffer.from(JSON.stringify({createdAt:last.created_at,id:last.id})).toString("base64url"):null;
  return {files,nextCursor,hasMore};
}
export async function listUserFileTags({userId}) {
  const db=requireDatabase();
  const result=await db.query(
    `SELECT DISTINCT tag FROM user_files f CROSS JOIN LATERAL unnest(f.tags) AS tags(tag)
     WHERE f.user_id=$1 ORDER BY tag ASC`,
    [userId]
  );
  return result.rows.map(row=>row.tag);
}
export async function updateUserFileTags({userId,fileId,tags}) {
  const db=requireDatabase();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!userId||!uuid.test(fileId||"")||!Array.isArray(tags)||tags.length>30)
    throw new TypeError("Provide up to 30 valid tags.");
  const clean=[...new Set(tags.map(tag=>typeof tag==="string"?tag.trim().toLowerCase():""))];
  if(clean.some(tag=>!tag||tag.length>32||! /^[a-z0-9][a-z0-9 _-]*$/.test(tag)))
    throw new TypeError("Tags must be 1–32 characters using letters, numbers, spaces, hyphens, or underscores.");
  const result=await db.query(
    `UPDATE user_files SET tags=$3::text[] WHERE id=$1 AND user_id=$2 RETURNING id,tags`,
    [fileId,userId,clean]
  );
  return result.rows[0]||null;
}

export async function createUserFileShare({userId,fileId,tokenHash,expiresAt,passwordHash=null,accessLevel="text_view",showFilename=true}) {
  const db=requireDatabase();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!userId||!uuid.test(fileId||"")||typeof tokenHash!=="string"||!/^[a-f0-9]{64}$/.test(tokenHash)||
     (passwordHash!==null&&(typeof passwordHash!=="string"||!/^scrypt\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/.test(passwordHash)))||
     !["text_view","metadata_only"].includes(accessLevel)||typeof showFilename!=="boolean")
    throw new TypeError("Valid document, token, password, and share permission metadata are required.");
  const expiry=new Date(expiresAt);
  if(Number.isNaN(expiry.getTime())||expiry<=new Date()||expiry>new Date(Date.now()+30*24*60*60*1000))
    throw new TypeError("Share expiry must be within the next 30 days.");
  const result=await db.query(
    `INSERT INTO user_file_shares(id,user_id,file_id,token_hash,password_hash,access_level,show_filename,expires_at)
     SELECT $1,$2,f.id,$4,$5,$6,$7,$8 FROM user_files f
     WHERE f.id=$3 AND f.user_id=$2 AND f.extraction_status='completed' AND f.extracted_text IS NOT NULL
     RETURNING id,file_id,expires_at,created_at,(password_hash IS NOT NULL) AS password_protected,access_level,show_filename`,
    [randomUUID(),userId,fileId,tokenHash,passwordHash,accessLevel,showFilename,expiry.toISOString()]
  );
  return result.rows[0]||null;
}
export async function listUserFileShares({userId,fileId}) {
  const db=requireDatabase();
  const result=await db.query(
    `SELECT id,file_id,expires_at,revoked_at,created_at,(password_hash IS NOT NULL) AS password_protected,access_level,show_filename,
       view_count,last_accessed_at,
       (revoked_at IS NULL AND expires_at>NOW()) AS active
     FROM user_file_shares WHERE user_id=$1 AND file_id=$2
     ORDER BY created_at DESC LIMIT 100`,
    [userId,fileId]
  );
  return result.rows;
}
export async function revokeUserFileShare({userId,fileId,shareId}) {
  const db=requireDatabase();
  const result=await db.query(
    `UPDATE user_file_shares SET revoked_at=NOW()
     WHERE id=$1 AND file_id=$2 AND user_id=$3 AND revoked_at IS NULL
     RETURNING id,file_id,revoked_at`,
    [shareId,fileId,userId]
  );
  return result.rows[0]||null;
}
export async function revokeAllUserFileShares({userId,fileId}) {
  const db=requireDatabase();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!userId||!uuid.test(fileId||""))throw new TypeError("A valid owner and file ID are required.");
  const result=await db.query(
    `UPDATE user_file_shares
     SET revoked_at=NOW()
     WHERE user_id=$1 AND file_id=$2 AND revoked_at IS NULL AND expires_at>NOW()
     RETURNING id`,
    [userId,fileId]
  );
  return {revokedCount:result.rowCount};
}

export async function recordPublicUserFileShareAccess({tokenHash}) {
  const db=requireDatabase();
  if(typeof tokenHash!=="string"||!/^[a-f0-9]{64}$/.test(tokenHash))return null;
  const result=await db.query(
    `UPDATE user_file_shares s
     SET view_count=s.view_count+1,last_accessed_at=NOW()
     WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>NOW()
       AND EXISTS (
         SELECT 1 FROM user_files f
         WHERE f.id=s.file_id AND f.user_id=s.user_id
           AND f.extraction_status='completed' AND f.extracted_text IS NOT NULL
       )
     RETURNING s.view_count,s.last_accessed_at`,
    [tokenHash]
  );
  return result.rows[0]||null;
}

export async function getPublicUserFileShare({tokenHash}) {
  const db=requireDatabase();
  if(typeof tokenHash!=="string"||!/^[a-f0-9]{64}$/.test(tokenHash))return null;
  const result=await db.query(
    `SELECT f.original_name,f.mime_type,f.extracted_text,s.expires_at,s.password_hash,s.access_level,s.show_filename
     FROM user_file_shares s JOIN user_files f
       ON f.id=s.file_id AND f.user_id=s.user_id
     WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>NOW()
       AND f.extraction_status='completed' AND f.extracted_text IS NOT NULL
     LIMIT 1`,
    [tokenHash]
  );
  return result.rows[0]||null;
}

export async function getUserFileTextPreview({ userId, fileId, offset = 0, limit = 12000 }) {
  const db = requireDatabase();
  if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(fileId || "") ||
      !Number.isInteger(offset) || offset < 0 || offset > 200000 ||
      !Number.isInteger(limit) || limit < 1 || limit > 12000) {
    throw new TypeError("A valid file and bounded preview range are required.");
  }
  const result = await db.query(
    `SELECT id, original_name, extracted_text, extracted_chars
     FROM user_files
     WHERE id = $1 AND user_id = $2 AND extraction_status = 'completed'
       AND extracted_text IS NOT NULL
     LIMIT 1`,
    [fileId, userId]
  );
  const file = result.rows[0];
  if (!file) return null;
  return {
    id: file.id,
    original_name: file.original_name,
    extracted_chars: file.extracted_chars,
    offset,
    text: file.extracted_text.slice(offset, offset + limit),
    hasMore: offset + limit < file.extracted_text.length
  };
}

export async function getUserFile({userId,fileId}) {
  const db=requireDatabase();const result=await db.query(`SELECT id,original_name,storage_key,mime_type,file_size,sha256,extraction_status,extracted_chars,created_at FROM user_files WHERE id=$1 AND user_id=$2 LIMIT 1`,[fileId,userId]);return result.rows[0]||null;
}

export async function getCompletedUserFilesForChat({ userId, fileIds, maxChars = 20000 }) {
  const db = requireDatabase();
  if (!userId || !Array.isArray(fileIds) || fileIds.length < 1 || fileIds.length > 3 ||
      !fileIds.every((id) => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) ||
      new Set(fileIds).size !== fileIds.length || !Number.isInteger(maxChars) || maxChars < 1 || maxChars > 20000) {
    throw new TypeError("One to three valid file IDs and a bounded context size are required.");
  }
  const result = await db.query(
    `SELECT id, original_name, extracted_text, extracted_chars
     FROM user_files
     WHERE user_id = $1 AND id = ANY($2::uuid[]) AND extraction_status = 'completed'
       AND extracted_text IS NOT NULL
     ORDER BY array_position($2::uuid[], id)`,
    [userId, fileIds]
  );
  if (result.rows.length !== fileIds.length) {
    const error = new Error("One or more selected files are unavailable or have not been extracted.");
    error.status = 400;
    throw error;
  }
  const totalChars = result.rows.reduce((sum, file) => sum + file.extracted_text.length, 0);
  if (totalChars > maxChars) {
    const error = new Error("Selected document text exceeds the 20,000-character chat limit. Attach fewer or shorter documents.");
    error.status = 413;
    throw error;
  }
  return result.rows;
}
export async function deleteUserFile({userId,fileId}) {
  const db=requireDatabase();const client=await db.connect();
  try{
    await client.query("BEGIN");
    const versions=await client.query("SELECT storage_key FROM user_file_versions WHERE file_id=$1 AND user_id=$2",[fileId,userId]);
    const deleted=await client.query("DELETE FROM user_files WHERE id=$1 AND user_id=$2 RETURNING storage_key",[fileId,userId]);
    if(!deleted.rows[0]){await client.query("ROLLBACK");return null;}
    await client.query("COMMIT");
    return {storageKeys:[...new Set([...versions.rows.map(row=>row.storage_key),deleted.rows[0].storage_key])]};
  }catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
}

export async function deleteUserFiles({userId,fileIds}) {
  const db=requireDatabase();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!userId||!Array.isArray(fileIds)||fileIds.length<1||fileIds.length>25||
     !fileIds.every(id=>typeof id==="string"&&uuid.test(id))||new Set(fileIds).size!==fileIds.length) {
    throw new TypeError("Select between 1 and 25 unique valid files.");
  }
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const versions=await client.query("SELECT file_id,storage_key FROM user_file_versions WHERE user_id=$1 AND file_id=ANY($2::uuid[])",[userId,fileIds]);
    const deleted=await client.query("DELETE FROM user_files WHERE user_id=$1 AND id=ANY($2::uuid[]) RETURNING id,storage_key",[userId,fileIds]);
    await client.query("COMMIT");
    return deleted.rows.map(file=>({
      id:file.id,
      storageKeys:[...new Set([...versions.rows.filter(version=>version.file_id===file.id).map(version=>version.storage_key),file.storage_key])]
    }));
  }catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
}
export async function listUserFileStorageKeys({ userId }) {
  const db=requireDatabase();
  const result=await db.query("SELECT storage_key FROM user_files WHERE user_id=$1 UNION SELECT storage_key FROM user_file_versions WHERE user_id=$1",[userId]);
  return result.rows.map(row=>row.storage_key);
}

export async function saveUserFileExtraction({ userId, fileId, extractedText, extractedChars }) {
  const db=requireDatabase();
  if(typeof extractedText!=="string"||!extractedText.trim()||extractedText.length>200000||
     !Number.isInteger(extractedChars)||extractedChars!==extractedText.length) {
    throw new TypeError("Valid extracted document text is required.");
  }
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const result=await client.query(
      `UPDATE user_files SET extraction_status='completed',extracted_text=$3,
         extracted_chars=$4,extracted_at=NOW()
       WHERE id=$1 AND user_id=$2
       RETURNING id,original_name,mime_type,file_size,extraction_status,extracted_chars,extracted_at,storage_key`,
      [fileId,userId,extractedText,extractedChars]
    );
    const file=result.rows[0];
    if(file)await client.query(
      `UPDATE user_file_versions SET extraction_status='completed',extracted_text=$3,
         extracted_chars=$4,extracted_at=NOW()
       WHERE file_id=$1 AND user_id=$2 AND storage_key=$5`,
      [fileId,userId,extractedText,extractedChars,file.storage_key]
    );
    await client.query("COMMIT");
    if(file)delete file.storage_key;
    return file||null;
  }catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
}
export async function markUserFileExtractionFailed({ userId, fileId }) {
  const db=requireDatabase();
  const client=await db.connect();
  try{
    await client.query("BEGIN");
    const current=await client.query("SELECT storage_key FROM user_files WHERE id=$1 AND user_id=$2",[fileId,userId]);
    await client.query(
      `UPDATE user_files SET extraction_status='failed',extracted_text=NULL,
         extracted_chars=0,extracted_at=NULL WHERE id=$1 AND user_id=$2`,
      [fileId,userId]
    );
    if(current.rows[0])await client.query(
      `UPDATE user_file_versions SET extraction_status='failed',extracted_text=NULL,
         extracted_chars=0,extracted_at=NULL WHERE file_id=$1 AND user_id=$2 AND storage_key=$3`,
      [fileId,userId,current.rows[0].storage_key]
    );
    await client.query("COMMIT");
  }catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
}


export async function getExtractedUserFileForChunking({ userId, fileId }) {
  const db = requireDatabase();
  const result = await db.query(
    `SELECT id, original_name, extracted_text, extracted_chars, extraction_status
     FROM user_files
     WHERE id = $1 AND user_id = $2 AND extraction_status = 'completed'
       AND extracted_text IS NOT NULL
     LIMIT 1`,
    [fileId, userId]
  );
  return result.rows[0] || null;
}

export async function replaceUserFileChunks({ userId, fileId, chunks }) {
  const db = requireDatabase();
  if (!userId || !fileId || !Array.isArray(chunks) || chunks.length < 1 || chunks.length > 200 ||
      !chunks.every((chunk, index) => chunk && chunk.chunkIndex === index &&
        typeof chunk.content === "string" && chunk.content.trim().length > 0 &&
        chunk.content.length <= 4000 && chunk.charCount === chunk.content.length &&
        (chunk.embedding === null || chunk.embedding === undefined ||
          (Array.isArray(chunk.embedding) && chunk.embedding.length >= 8 && chunk.embedding.length <= 8192 && chunk.embedding.every(Number.isFinite))))) {
    throw new TypeError("A valid bounded list of document chunks is required.");
  }
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const owner = await client.query(
      `SELECT id FROM user_files
       WHERE id = $1 AND user_id = $2 AND extraction_status = 'completed'
       FOR UPDATE`,
      [fileId, userId]
    );
    if (!owner.rows[0]) {
      const error = new Error("Extracted file not found for this account.");
      error.status = 404;
      throw error;
    }
    await client.query("DELETE FROM user_file_chunks WHERE file_id = $1 AND user_id = $2", [fileId, userId]);
    for (const chunk of chunks) {
      await client.query(
        `INSERT INTO user_file_chunks (id, file_id, user_id, chunk_index, content, char_count, embedding, embedding_model)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
        [randomUUID(), fileId, userId, chunk.chunkIndex, chunk.content, chunk.charCount,
          chunk.embedding ? JSON.stringify(chunk.embedding) : null, chunk.embedding ? (chunk.embeddingModel || null) : null]
      );
    }
    await client.query("COMMIT");
    return { fileId, chunkCount: chunks.length, totalChars: chunks.reduce((sum, chunk) => sum + chunk.charCount, 0) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getUserFileChunkSummary({ userId, fileId }) {
  const db = requireDatabase();
  const result = await db.query(
    `SELECT count(*)::int AS chunk_count, COALESCE(sum(char_count), 0)::int AS total_chars
     FROM user_file_chunks
     WHERE user_id = $1 AND file_id = $2`,
    [userId, fileId]
  );
  return result.rows[0] || { chunk_count: 0, total_chars: 0 };
}


export async function getUserFileChunksForChat({ userId, fileIds }) {
  const db = requireDatabase();
  if (!userId || !Array.isArray(fileIds) || fileIds.length < 1 || fileIds.length > 3 ||
      !fileIds.every((id) => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) ||
      new Set(fileIds).size !== fileIds.length) {
    throw new TypeError("One to three valid file IDs are required.");
  }
  const result = await db.query(
    `SELECT c.file_id, c.chunk_index, c.content, c.embedding, c.embedding_model, f.original_name
     FROM user_file_chunks c
     INNER JOIN user_files f ON f.id = c.file_id AND f.user_id = c.user_id
     WHERE c.user_id = $1 AND c.file_id = ANY($2::uuid[])
       AND f.extraction_status = 'completed'
     ORDER BY array_position($2::uuid[], c.file_id), c.chunk_index`,
    [userId, fileIds]
  );
  return result.rows;
}


export async function listUserFileCollections({userId}) {
  const db=requireDatabase();
  const result=await db.query(
    `SELECT c.id,c.name,c.created_at,c.updated_at,COUNT(f.id)::int AS file_count
     FROM user_file_collections c LEFT JOIN user_files f
       ON f.collection_id=c.id AND f.user_id=c.user_id
     WHERE c.user_id=$1 GROUP BY c.id ORDER BY c.name ASC`,
    [userId]
  );
  return result.rows;
}
export async function createUserFileCollection({userId,name}) {
  const db=requireDatabase();
  if(!userId||typeof name!=="string"||!name.trim()||name.trim().length>80)
    throw new TypeError("Collection name must be between 1 and 80 characters.");
  const result=await db.query(
    `INSERT INTO user_file_collections(id,user_id,name)
     VALUES($1,$2,$3) RETURNING id,name,created_at,updated_at`,
    [randomUUID(),userId,name.trim()]
  );
  return result.rows[0];
}
export async function renameUserFileCollection({userId,collectionId,name}) {
  const db=requireDatabase();
  const clean=typeof name==="string"?name.trim():"";
  if(!userId||!collectionId||!clean||clean.length>80) throw new TypeError("Collection name must be between 1 and 80 characters.");
  const result=await db.query(`UPDATE user_file_collections SET name=$3,updated_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING id,name,created_at,updated_at`,[collectionId,userId,clean]);
  return result.rows[0]||null;
}
export async function deleteUserFileCollection({userId,collectionId}) {
  const db=requireDatabase();
  const client=await db.connect();
  try {
    await client.query("BEGIN");
    const owner=await client.query("SELECT id FROM user_file_collections WHERE id=$1 AND user_id=$2 FOR UPDATE",[collectionId,userId]);
    if(!owner.rows[0]){await client.query("ROLLBACK");return null;}
    await client.query("UPDATE user_files SET collection_id=NULL WHERE collection_id=$1 AND user_id=$2",[collectionId,userId]);
    await client.query("DELETE FROM user_file_collections WHERE id=$1 AND user_id=$2",[collectionId,userId]);
    await client.query("COMMIT");
    return {id:collectionId};
  } catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
}
export async function assignUserFileCollection({userId,fileId,collectionId}) {
  const db=requireDatabase();
  const result=await db.query(
    `UPDATE user_files f SET collection_id=$3
     WHERE f.id=$1 AND f.user_id=$2
       AND ($3::uuid IS NULL OR EXISTS(
         SELECT 1 FROM user_file_collections c WHERE c.id=$3 AND c.user_id=$2
       ))
     RETURNING f.id,f.collection_id`,
    [fileId,userId,collectionId]
  );
  return result.rows[0]||null;
}
