import test from "node:test";
import assert from "node:assert/strict";
import { generateReply, streamReply } from "../backend/services/ai-provider.js";

async function withProviderConfig(run, overrides = {}) {
  const previous = {
    AI_API_KEY: process.env.AI_API_KEY,
    AI_MODEL: process.env.AI_MODEL,
    AI_BASE_URL: process.env.AI_BASE_URL
  };
  process.env.AI_API_KEY = "test-key-not-real";
  process.env.AI_MODEL = "test-model";
  process.env.AI_BASE_URL = "https://provider.example/v1";
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("generateReply sends the system prompt and returns provider text", async () => {
  await withProviderConfig(async () => {
    const originalFetch = globalThis.fetch;
    let requestedUrl;
    let requestedOptions;
    globalThis.fetch = async (url, options) => {
      requestedUrl = String(url);
      requestedOptions = options;
      return new Response(JSON.stringify({
        choices: [{ message: { content: "  Hello from HIRA AI  " } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      const reply = await generateReply([{ role: "user", content: "Hello" }]);
      assert.equal(reply, "Hello from HIRA AI");
      assert.equal(requestedUrl, "https://provider.example/v1/chat/completions");
      assert.equal(requestedOptions.headers.Authorization, "Bearer test-key-not-real");
      const payload = JSON.parse(requestedOptions.body);
      assert.equal(payload.model, "test-model");
      assert.equal(payload.stream, false);
      assert.equal(payload.messages[0].role, "system");
      assert.equal(payload.messages.at(-1).content, "Hello");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("generateReply maps provider rate limiting to HTTP 429", async () => {
  await withProviderConfig(async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("busy", { status: 429 });
    try {
      await assert.rejects(
        generateReply([{ role: "user", content: "Hello" }]),
        (error) => error.status === 429 && /busy/i.test(error.message)
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("streamReply parses chunked CRLF SSE events and returns the full response", async () => {
  await withProviderConfig(async () => {
    const originalFetch = globalThis.fetch;
    const frames = [
      'data: {"choices":[{"delta":{"content":"Hello "}}]}\r\n\r\n',
      'data: {"choices":[{"delta":{"content":"there"}}]}\r\n\r\n',
      "data: [DONE]\r\n\r\n"
    ];
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame));
        controller.close();
      }
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
    try {
      const received = [];
      const reply = await streamReply([{ role: "user", content: "Hello" }], (delta) => received.push(delta));
      assert.equal(reply, "Hello there");
      assert.deepEqual(received, ["Hello ", "there"]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("provider adapter rejects insecure remote HTTP endpoints", async () => {
  await withProviderConfig(async () => {
    process.env.AI_BASE_URL = "http://provider.example/v1";
    await assert.rejects(
      generateReply([{ role: "user", content: "Hello" }]),
      (error) => error.status === 500 && /HTTPS/i.test(error.message)
    );
  });
});

test("streamReply reports an empty provider stream", async () => {
  await withProviderConfig(async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("data: [DONE]\n\n", {
      status: 200,
      headers: { "content-type": "text/event-stream" }
    });
    try {
      await assert.rejects(
        streamReply([{ role: "user", content: "Hello" }], () => {}),
        /empty response/i
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
