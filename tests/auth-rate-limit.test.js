import test from "node:test";
import assert from "node:assert/strict";
import { createAuthRateLimiter } from "../backend/services/auth-rate-limit.js";

function responseRecorder() {
  return {
    headers: {}, statusCode: 200, body: null,
    set(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test("PostgreSQL auth limiter hashes IP keys and allows the first ten requests", async () => {
  const calls = [];
  const limiter = createAuthRateLimiter({
    query: async (sql, values) => {
      calls.push({ sql, values });
      return { rows: [{ request_count: calls.length, expires_at: new Date(Date.now() + 60_000) }] };
    }
  });
  let nextCalls = 0;
  for (let i = 0; i < 10; i += 1) {
    const res = responseRecorder();
    await limiter({ ip: "203.0.113.10", socket: {} }, res, () => { nextCalls += 1; });
    assert.equal(res.statusCode, 200);
  }
  assert.equal(nextCalls, 10);
  assert.match(calls[0].sql, /ON CONFLICT/);
  assert.equal(calls[0].values[0].length, 64);
  assert.notEqual(calls[0].values[0], "203.0.113.10");
});

test("PostgreSQL auth limiter returns 429 and Retry-After after ten requests", async () => {
  const limiter = createAuthRateLimiter({
    query: async () => ({ rows: [{ request_count: 11, expires_at: new Date(Date.now() + 60_000) }] })
  });
  const res = responseRecorder();
  let nextCalls = 0;
  await limiter({ ip: "203.0.113.11", socket: {} }, res, () => { nextCalls += 1; });
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["retry-after"], "60");
  assert.equal(nextCalls, 0);
});

test("PostgreSQL auth limiter fails closed when the database is unavailable", async () => {
  const limiter = createAuthRateLimiter({ query: async () => { throw new Error("database offline"); } });
  const res = responseRecorder();
  let nextCalls = 0;
  await limiter({ ip: "203.0.113.12", socket: {} }, res, () => { nextCalls += 1; });
  assert.equal(res.statusCode, 503);
  assert.equal(nextCalls, 0);
});

test("PostgreSQL auth limiter uses a fixed 15-minute window", async () => {
  const currentTime = 1_800_000_000_000;
  let callValues;
  const limiter = createAuthRateLimiter({
    now: () => currentTime,
    query: async (_sql, values) => {
      callValues = values;
      return { rows: [{ request_count: 1, expires_at: new Date(values[2]) }] };
    }
  });
  const res = responseRecorder();
  await limiter({ ip: "203.0.113.13", socket: {} }, res, () => {});
  assert.equal(res.statusCode, 200);
  assert.equal(callValues[1], currentTime);
});
