import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import app from "../backend/server.js";

const server = createServer(app);
let baseUrl;

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("auth endpoints reject an untrusted Origin before account processing", async () => {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://untrusted.example.test",
      "x-forwarded-for": "198.51.100.201"
    },
    body: JSON.stringify({ email: "person@example.test", password: "not-a-real-password" })
  });

  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /origin/i);
});

test("authentication routes enforce the configured attempt limit and Retry-After", async () => {
  const headers = {
    "content-type": "application/json",
    "x-forwarded-for": "198.51.100.202"
  };

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers,
      body: JSON.stringify({})
    });
    // The route may return 200 or 503 depending on whether CI/local PostgreSQL is configured.
    assert.ok([200, 503].includes(response.status));
  }

  const limited = await fetch(`${baseUrl}/api/auth/logout`, {
    method: "POST",
    headers,
    body: JSON.stringify({})
  });

  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "900");
  assert.match((await limited.json()).error, /too many authentication/i);
});

test("different client IPs receive independent authentication rate-limit buckets", async () => {
  for (const ip of ["198.51.100.203", "198.51.100.204"]) {
    const response = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": ip
      },
      body: JSON.stringify({})
    });
    assert.ok([200, 503].includes(response.status));
    assert.notEqual(response.status, 429);
  }
});
