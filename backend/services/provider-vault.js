import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const LEGACY_KEY_ENV = "USER_PROVIDER_VAULT_KEY";
const KEYRING_ENV = "USER_PROVIDER_VAULT_KEYS_JSON";
const CURRENT_VERSION_ENV = "USER_PROVIDER_VAULT_CURRENT_VERSION";

function decodeKey(encoded) {
  if (typeof encoded !== "string" || !encoded.trim()) return null;
  const value = encoded.trim();
  const key = /^[a-f0-9]{64}$/i.test(value)
    ? Buffer.from(value, "hex")
    : Buffer.from(value, "base64");
  if (key.length !== 32) {
    const error = new Error("Provider vault keys must decode to exactly 32 bytes.");
    error.code = "VAULT_KEY_INVALID";
    throw error;
  }
  return key;
}

function getKeyring() {
  const raw = process.env[KEYRING_ENV];
  if (!raw) {
    const legacy = decodeKey(process.env[LEGACY_KEY_ENV]);
    if (!legacy) {
      const error = new Error("Provider credential vault is not configured.");
      error.code = "VAULT_NOT_CONFIGURED";
      throw error;
    }
    return { keys: new Map([[1, legacy]]), currentVersion: 1 };
  }

  let parsed;
  try { parsed = JSON.parse(raw); }
  catch {
    const error = new Error("Provider vault keyring must be valid JSON.");
    error.code = "VAULT_KEYRING_INVALID";
    throw error;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    const error = new Error("Provider vault keyring must be a version-to-key object.");
    error.code = "VAULT_KEYRING_INVALID";
    throw error;
  }
  const keys = new Map();
  for (const [versionText, encoded] of Object.entries(parsed)) {
    if (!/^[1-9][0-9]{0,3}$/.test(versionText)) {
      throw new Error("Provider vault key versions must be positive integers.");
    }
    const decoded = decodeKey(encoded);
    if (!decoded) throw new Error("Every provider vault key version must have a key.");
    keys.set(Number(versionText), decoded);
  }
  const currentVersion = Number(process.env[CURRENT_VERSION_ENV] || 1);
  if (!Number.isSafeInteger(currentVersion) || currentVersion < 1 || !keys.has(currentVersion)) {
    const error = new Error("Current provider vault key version is missing from the keyring.");
    error.code = "VAULT_CURRENT_KEY_MISSING";
    throw error;
  }
  return { keys, currentVersion };
}

function keyForVersion(version) {
  const { keys } = getKeyring();
  const key = keys.get(Number(version));
  if (!key) {
    const error = new Error("Provider vault key version is not available.");
    error.code = "VAULT_KEY_VERSION_MISSING";
    throw error;
  }
  return key;
}

export function encryptProviderSecret(secret, userId) {
  if (typeof secret !== "string" || secret.length < 8 || secret.length > 4096 ||
      typeof userId !== "string" || !userId) {
    throw new TypeError("A valid provider secret and account ID are required.");
  }
  const { currentVersion } = getKeyring();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyForVersion(currentVersion), nonce);
  cipher.setAAD(Buffer.from("hira-provider-v1:" + userId, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    nonce: nonce.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion: currentVersion
  };
}

export function decryptProviderSecret(record, userId) {
  const version = Number(record?.key_version ?? record?.keyVersion);
  if (!record || !Number.isSafeInteger(version) || version < 1 || typeof userId !== "string" || !userId) {
    throw new Error("Unsupported provider credential record.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    keyForVersion(version),
    Buffer.from(record.nonce, "base64")
  );
  decipher.setAAD(Buffer.from("hira-provider-v1:" + userId, "utf8"));
  decipher.setAuthTag(Buffer.from(record.auth_tag ?? record.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(record.encrypted_secret ?? record.ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8");
}
