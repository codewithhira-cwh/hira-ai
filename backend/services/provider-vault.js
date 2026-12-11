import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const KEY_ENV = "USER_PROVIDER_VAULT_KEY";

function getMasterKey() {
  const encoded = process.env[KEY_ENV]?.trim();
  if (!encoded) {
    const error = new Error("Provider credential vault is not configured.");
    error.code = "VAULT_NOT_CONFIGURED";
    throw error;
  }
  let key;
  try {
    key = /^[a-f0-9]{64}$/i.test(encoded)
      ? Buffer.from(encoded, "hex")
      : Buffer.from(encoded, "base64");
  } catch {
    key = Buffer.alloc(0);
  }
  if (key.length !== 32) {
    const error = new Error("Provider credential vault key must decode to exactly 32 bytes.");
    error.code = "VAULT_KEY_INVALID";
    throw error;
  }
  return key;
}

export function encryptProviderSecret(secret, userId) {
  if (typeof secret !== "string" || secret.length < 8 || secret.length > 4096 ||
      typeof userId !== "string" || !userId) {
    throw new TypeError("A valid provider secret and account ID are required.");
  }
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getMasterKey(), nonce);
  cipher.setAAD(Buffer.from("hira-provider-v1:" + userId, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    nonce: nonce.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion: 1
  };
}

export function decryptProviderSecret(record, userId) {
  if (!record || record.key_version !== 1 || typeof userId !== "string") {
    throw new Error("Unsupported provider credential record.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    getMasterKey(),
    Buffer.from(record.nonce, "base64")
  );
  decipher.setAAD(Buffer.from("hira-provider-v1:" + userId, "utf8"));
  decipher.setAuthTag(Buffer.from(record.auth_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(record.encrypted_secret, "base64")),
    decipher.final()
  ]).toString("utf8");
}
