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
