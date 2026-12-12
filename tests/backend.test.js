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

test("chat generation can require a database-backed signed-in session", async () => {
  const previous = process.env.CHAT_AUTH_REQUIRED;
  process.env.CHAT_AUTH_REQUIRED = "true";
  try {
    for (const endpoint of ["/api/chat", "/api/chat/stream"]) {
      const response = await fetch(`${baseUrl}${endpoint}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.9" },
        body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })
      });
      assert.equal(response.status, 503);
      assert.match((await response.json()).error, /database is configured/i);
    }
  } finally {
    if (previous === undefined) delete process.env.CHAT_AUTH_REQUIRED;
    else process.env.CHAT_AUTH_REQUIRED = previous;
  }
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

test("chat endpoint validates older turns before trimming provider history", async () => {
  const invalidRole = Array.from({ length: 21 }, (_, index) => ({
    role: index === 0 ? "system" : "user",
    content: "Hello"
  }));
  const oversizedOldTurn = Array.from({ length: 21 }, (_, index) => ({
    role: "user",
    content: index === 0 ? "x".repeat(8_001) : "Hello"
  }));

  for (const messages of [invalidRole, oversizedOldTurn]) {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.44" },
      body: JSON.stringify({ messages })
    });
    assert.equal(response.status, 400);
  }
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

test("stream endpoint includes Retry-After when its rate limit is reached", async () => {
  const headers = { "content-type": "application/json", "x-forwarded-for": "198.51.100.45" };
  for (let i = 0; i < 20; i += 1) {
    const response = await fetch(`${baseUrl}/api/chat/stream`, {
      method: "POST",
      headers,
      body: JSON.stringify({ messages: [{ role: "user", content: " " }] })
    });
    assert.equal(response.status, 400);
  }

  const limited = await fetch(`${baseUrl}/api/chat/stream`, {
    method: "POST",
    headers,
    body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] })
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assert.match((await limited.json()).error, /too many requests/i);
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

test("API responses include baseline security headers and hide Express", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(response.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
  assert.equal(response.headers.get("x-powered-by"), null);
});

test("CORS allows configured origins and rejects unknown origins", async () => {
  const previousOrigins = process.env.CORS_ORIGINS;
  process.env.CORS_ORIGINS = "https://app.example.test";
  try {
    const allowed = await fetch(`${baseUrl}/api/health`, {
      headers: { origin: "https://app.example.test" }
    });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("access-control-allow-origin"), "https://app.example.test");

    const denied = await fetch(`${baseUrl}/api/health`, {
      headers: { origin: "https://unknown.example.test" }
    });
    assert.equal(denied.status, 403);
  } finally {
    if (previousOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = previousOrigins;
  }
});

test("CORS preflight returns allowed methods for a configured origin", async () => {
  const previousOrigins = process.env.CORS_ORIGINS;
  process.env.CORS_ORIGINS = "https://app.example.test";
  try {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "OPTIONS",
      headers: {
        origin: "https://app.example.test",
        "access-control-request-method": "POST"
      }
    });
    assert.equal(response.status, 204);
    assert.match(response.headers.get("access-control-allow-methods"), /POST/);
  } finally {
    if (previousOrigins === undefined) delete process.env.CORS_ORIGINS;
    else process.env.CORS_ORIGINS = previousOrigins;
  }
});

test("malformed JSON receives a safe JSON error response", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{invalid-json"
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /valid JSON/i);
});

test("request bodies over one megabyte receive a JSON 413 response", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ padding: "x".repeat(1_050_000) })
  });
  assert.equal(response.status, 413);
  assert.match((await response.json()).error, /1 MB/i);
});

test("email verification and password reset routes require database setup", async () => {
  const requests = [
    ["/api/auth/verify-email", { token: "A".repeat(43) }],
    ["/api/auth/forgot-password", { email: "sample@example.test" }],
    ["/api/auth/reset-password", { token: "A".repeat(43), password: "a-long-test-password" }]
  ];
  for (const [endpoint, body] of requests) {
    const response = await fetch(`${baseUrl}${endpoint}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.43" }, body: JSON.stringify(body) });
    assert.equal(response.status, 503);
  }
});

test("signup and login require a configured database before account operations", async () => {
  for (const endpoint of ["/api/auth/signup", "/api/auth/login"]) {
    const response = await fetch(`${baseUrl}${endpoint}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.41" },
      body: JSON.stringify({ email: "sample@example.test", password: "a-long-test-password" })
    });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /database is configured/i);
  }
});

test("authentication rejects weak signup passwords before database access", async () => {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.42" },
    body: JSON.stringify({ email: "sample@example.test", password: "short" })
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /12–128 characters/i);
});


test("conversation API requires a configured database before session lookup", async () => {
  const response = await fetch(`${baseUrl}/api/conversations`);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /database is configured/i);
});

test("conversation mutations reject cross-origin requests", async () => {
  const response = await fetch(`${baseUrl}/api/conversations`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://attacker.example.test"
    },
    body: JSON.stringify({ title: "Should not be created" })
  });
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /origin/i);
});


test("memory API requires a database-backed signed-in session", async () => {
  const response = await fetch(`${baseUrl}/api/memory`);
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /database is configured/i);
});

test("memory mutations reject cross-origin requests before account access", async () => {
  const response = await fetch(`${baseUrl}/api/memory/settings`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      origin: "https://attacker.example.test"
    },
    body: JSON.stringify({ enabled: true })
  });
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /origin/i);
});

test("requesting memory context requires a database-backed session", async () => {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.51" },
    body: JSON.stringify({
      useMemory: true,
      messages: [{ role: "user", content: "Hello" }]
    })
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /database is configured/i);
});
