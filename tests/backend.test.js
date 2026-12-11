import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import app from "../backend/server.js";

const previousApiKey = process.env.AI_API_KEY;
const previousModel = process.env.AI_MODEL;
delete process.env.AI_API_KEY;
delete process.env.AI_MODEL;

const server = createServer(app);
let baseUrl;

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (previousApiKey === undefined) delete process.env.AI_API_KEY;
  else process.env.AI_API_KEY = previousApiKey;
  if (previousModel === undefined) delete process.env.AI_MODEL;
  else process.env.AI_MODEL = previousModel;
});

test("health endpoint reports backend readiness without provider credentials", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.status, "backend-ready");
  assert.equal(body.providerConfigured, false);
});

test("chat endpoint rejects a missing messages array", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.10" },
    body: JSON.stringify({})
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /messages array/i);
});

test("chat endpoint rejects invalid roles and messages not ending with a user turn", async () => {
  for (const messages of [
    [{ role: "system", content: "not allowed" }],
    [{ role: "assistant", content: "assistant cannot be the final turn" }],
    [{ role: "user", content: "   " }]
  ]) {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.11" },
      body: JSON.stringify({ messages })
    });
    assert.equal(response.status, 400);
  }
});

test("chat endpoint rejects oversized message histories", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.14" },
    body: JSON.stringify({ messages: Array.from({ length: 101 }, () => ({ role: "user", content: "Hello" })) })
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /100 incoming messages/i);
});

test("chat endpoint returns a clear configuration error when no provider is configured", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.12" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Hello HIRA AI" }] })
  });

  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not configured/i);
});

test("chat endpoint enforces its per-IP request limit", async () => {
  const headers = { "content-type": "application/json", "x-forwarded-for": "198.51.100.13" };
  for (let i = 0; i < 20; i += 1) {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({})
    });
    assert.equal(response.status, 400);
  }

  const limited = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers,
    body: JSON.stringify({})
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
});


test("stream endpoint validates requests before opening a stream", async () => {
  const response = await fetch(`${baseUrl}/api/chat/stream`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.21" },
    body: JSON.stringify({ messages: [{ role: "user", content: "   " }] })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /valid user\/assistant/i);
});

test("stream endpoint reports missing provider configuration before streaming", async () => {
  const response = await fetch(`${baseUrl}/api/chat/stream`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.22" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /not configured/i);
});
