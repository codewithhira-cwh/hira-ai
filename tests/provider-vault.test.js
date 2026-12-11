import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.USER_PROVIDER_VAULT_KEY = randomBytes(32).toString("hex");
const { encryptProviderSecret, decryptProviderSecret } = await import("../backend/services/provider-vault.js");

test("provider vault encrypts and decrypts a credential for its account", () => {
  const userId = "user-123";
  const secret = "example-provider-secret-123";
  const encrypted = encryptProviderSecret(secret, userId);
  assert.notEqual(encrypted.ciphertext, Buffer.from(secret).toString("base64"));
  assert.equal(decryptProviderSecret({
    encrypted_secret: encrypted.ciphertext,
    nonce: encrypted.nonce,
    auth_tag: encrypted.authTag,
    key_version: encrypted.keyVersion
  }, userId), secret);
});

test("provider vault binds encrypted credentials to the account ID", () => {
  const encrypted = encryptProviderSecret("another-example-secret", "owner-a");
  assert.throws(() => decryptProviderSecret({
    encrypted_secret: encrypted.ciphertext,
    nonce: encrypted.nonce,
    auth_tag: encrypted.authTag,
    key_version: encrypted.keyVersion
  }, "owner-b"));
});

test("provider vault rejects modified ciphertext", () => {
  const encrypted = encryptProviderSecret("tamper-check-secret", "owner-c");
  const modified = {
    encrypted_secret: Buffer.from(encrypted.ciphertext, "base64").map((byte, index) => index === 0 ? byte ^ 1 : byte).toString("base64"),
    nonce: encrypted.nonce,
    auth_tag: encrypted.authTag,
    key_version: encrypted.keyVersion
  };
  assert.throws(() => decryptProviderSecret(modified, "owner-c"));
});

test("provider vault rejects an invalid master key", async () => {
  const original = process.env.USER_PROVIDER_VAULT_KEY;
  process.env.USER_PROVIDER_VAULT_KEY = "too-short";
  try {
    assert.throws(() => encryptProviderSecret("valid-example-secret", "owner-d"), /exactly 32 bytes/);
  } finally {
    process.env.USER_PROVIDER_VAULT_KEY = original;
  }
});


test("provider vault decrypts old key versions and encrypts with the current version", () => {
  const oldKey = randomBytes(32).toString("hex");
  const newKey = randomBytes(32).toString("hex");
  const originalKey = process.env.USER_PROVIDER_VAULT_KEY;
  const originalRing = process.env.USER_PROVIDER_VAULT_KEYS_JSON;
  const originalVersion = process.env.USER_PROVIDER_VAULT_CURRENT_VERSION;
  try {
    delete process.env.USER_PROVIDER_VAULT_KEYS_JSON;
    delete process.env.USER_PROVIDER_VAULT_CURRENT_VERSION;
    process.env.USER_PROVIDER_VAULT_KEY = oldKey;
    const oldRecord = encryptProviderSecret("rotation-example-secret", "rotation-user");
    process.env.USER_PROVIDER_VAULT_KEYS_JSON = JSON.stringify({ "1": oldKey, "2": newKey });
    process.env.USER_PROVIDER_VAULT_CURRENT_VERSION = "2";
    assert.equal(decryptProviderSecret({
      encrypted_secret: oldRecord.ciphertext,
      nonce: oldRecord.nonce,
      auth_tag: oldRecord.authTag,
      key_version: oldRecord.keyVersion
    }, "rotation-user"), "rotation-example-secret");
    const rotated = encryptProviderSecret("rotation-example-secret", "rotation-user");
    assert.equal(rotated.keyVersion, 2);
    assert.equal(decryptProviderSecret({
      encrypted_secret: rotated.ciphertext,
      nonce: rotated.nonce,
      auth_tag: rotated.authTag,
      key_version: rotated.keyVersion
    }, "rotation-user"), "rotation-example-secret");
  } finally {
    if (originalKey === undefined) delete process.env.USER_PROVIDER_VAULT_KEY;
    else process.env.USER_PROVIDER_VAULT_KEY = originalKey;
    if (originalRing === undefined) delete process.env.USER_PROVIDER_VAULT_KEYS_JSON;
    else process.env.USER_PROVIDER_VAULT_KEYS_JSON = originalRing;
    if (originalVersion === undefined) delete process.env.USER_PROVIDER_VAULT_CURRENT_VERSION;
    else process.env.USER_PROVIDER_VAULT_CURRENT_VERSION = originalVersion;
  }
});

test("provider vault rejects records whose key version is missing from the keyring", () => {
  const originalRing = process.env.USER_PROVIDER_VAULT_KEYS_JSON;
  const originalVersion = process.env.USER_PROVIDER_VAULT_CURRENT_VERSION;
  try {
    process.env.USER_PROVIDER_VAULT_KEYS_JSON = JSON.stringify({ "2": randomBytes(32).toString("hex") });
    process.env.USER_PROVIDER_VAULT_CURRENT_VERSION = "2";
    assert.throws(() => decryptProviderSecret({
      encrypted_secret: Buffer.alloc(16).toString("base64"),
      nonce: randomBytes(12).toString("base64"),
      auth_tag: randomBytes(16).toString("base64"),
      key_version: 1
    }, "missing-key-user"), /key version is not available/i);
  } finally {
    if (originalRing === undefined) delete process.env.USER_PROVIDER_VAULT_KEYS_JSON;
    else process.env.USER_PROVIDER_VAULT_KEYS_JSON = originalRing;
    if (originalVersion === undefined) delete process.env.USER_PROVIDER_VAULT_CURRENT_VERSION;
    else process.env.USER_PROVIDER_VAULT_CURRENT_VERSION = originalVersion;
  }
});
