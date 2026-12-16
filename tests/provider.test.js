import test from "node:test";
import assert from "node:assert/strict";
import { generateReply, generateReplyWithMetadata, streamReply } from "../backend/services/ai-provider.js";
import { validProviderId } from "../backend/routes/provider-credentials.js";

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

test("legacy provider rejects a model that is not in its configured model catalog", async () => {
  await withProviderConfig(async () => {
    const originalFetch = globalThis.fetch;
    let called = false;
    globalThis.fetch = async () => { called = true; return new Response("{}"); };
    try {
      await assert.rejects(
        generateReplyWithMetadata([{ role: "user", content: "Hello" }], { model: "unlisted-model" }),
        (error) => error.status === 400 && /model is not available/i.test(error.message)
      );
      assert.equal(called, false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("generateReply retries a temporary provider 503 once before succeeding", async () => {
  await withProviderConfig(async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) return new Response("temporarily unavailable", { status: 503 });
      return new Response(JSON.stringify({
        choices: [{ message: { content: "Recovered response" } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      const result = await generateReplyWithMetadata([{ role: "user", content: "Hello" }]);
      assert.equal(result.reply, "Recovered response");
      assert.equal(calls, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("generateReply respects a provider Retry-After hint", async () => {
  await withProviderConfig(async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) return new Response("temporarily unavailable", {
        status: 503,
        headers: { "retry-after": "0.05" }
      });
      return new Response(JSON.stringify({
        choices: [{ message: { content: "Recovered after provider hint" } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    };
    const startedAt = performance.now();
    try {
      const result = await generateReplyWithMetadata([{ role: "user", content: "Hello" }]);
      const elapsedMs = performance.now() - startedAt;
      assert.equal(result.reply, "Recovered after provider hint");
      assert.equal(calls, 2);
      assert.ok(elapsedMs >= 35, `expected Retry-After delay, got ${elapsedMs.toFixed(1)}ms`);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test("streamReply retries a temporary provider 503 before opening the stream", async () => {
  await withProviderConfig(async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) return new Response("temporarily unavailable", { status: 503 });
      return new Response(
        'data: {"choices":[{"delta":{"content":"Recovered stream"}}]}\n\ndata: [DONE]\n\n',
        { status: 200, headers: { "content-type": "text/event-stream" } }
      );
    };
    try {
      const chunks = [];
      const reply = await streamReply([{ role: "user", content: "Hello" }], (delta) => chunks.push(delta));
      assert.equal(reply, "Recovered stream");
      assert.deepEqual(chunks, ["Recovered stream"]);
      assert.equal(calls, 2);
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


test("Gemini adapter uses native generateContent protocol and keeps key out of URL", async () => {
  const previous = { AI_PROVIDERS_JSON: process.env.AI_PROVIDERS_JSON, GEMINI_API_KEY: process.env.GEMINI_API_KEY };
  process.env.AI_PROVIDERS_JSON = JSON.stringify([{
    id: "gemini", name: "Gemini", protocol: "gemini", apiKeyEnv: "GEMINI_API_KEY",
    models: [{ id: "gemini-test-model", name: "Gemini test" }]
  }]);
  process.env.GEMINI_API_KEY = "test-gemini-key";
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Gemini reply" }] } }] }), { status: 200 });
  };
  try {
    assert.equal(await generateReply([{ role: "system", content: "Saved preference: concise replies." }, { role: "system", content: "Saved project context [project · HIRA AI]: keep API modules isolated." }, { role: "user", content: "Hello" }], { providerId: "gemini" }), "Gemini reply");
    assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-test-model:generateContent");
    assert.equal(request.options.headers["x-goog-api-key"], "test-gemini-key");
    assert.equal(new URL(request.url).searchParams.has("key"), false);
    const geminiBody = JSON.parse(request.options.body);
    assert.match(geminiBody.systemInstruction.parts[0].text, /Saved preference: concise replies/);
    assert.match(geminiBody.systemInstruction.parts[0].text, /Saved project context \[project · HIRA AI\]/);
    assert.equal(geminiBody.contents.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});

test("Claude adapter uses native Messages API and extracts text blocks", async () => {
  const previous = { AI_PROVIDERS_JSON: process.env.AI_PROVIDERS_JSON, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY };
  process.env.AI_PROVIDERS_JSON = JSON.stringify([{
    id: "claude", name: "Claude", protocol: "anthropic", apiKeyEnv: "ANTHROPIC_API_KEY",
    models: [{ id: "claude-test-model", name: "Claude test" }]
  }]);
  process.env.ANTHROPIC_API_KEY = "test-claude-key";
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ content: [{ type: "text", text: "Claude reply" }] }), { status: 200 });
  };
  try {
    assert.equal(await generateReply([{ role: "system", content: "Saved preference: concise replies." }, { role: "user", content: "Hello" }], { providerId: "claude" }), "Claude reply");
    assert.equal(request.url, "https://api.anthropic.com/v1/messages");
    assert.equal(request.options.headers["x-api-key"], "test-claude-key");
    assert.equal(request.options.headers["anthropic-version"], "2023-06-01");
    assert.equal(request.body.max_tokens, 2048);
    assert.match(request.body.system, /Saved preference: concise replies/);
    assert.equal(request.body.messages.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});

test("Claude streaming adapter reads native content_block_delta events", async () => {
  const previous = { AI_PROVIDERS_JSON: process.env.AI_PROVIDERS_JSON, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY };
  process.env.AI_PROVIDERS_JSON = JSON.stringify([{
    id: "claude", name: "Claude", protocol: "anthropic", apiKeyEnv: "ANTHROPIC_API_KEY",
    models: [{ id: "claude-test-model", name: "Claude test" }]
  }]);
  process.env.ANTHROPIC_API_KEY = "test-claude-key";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response([
    'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}\n\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n\n'
  ].join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
  try {
    const chunks = [];
    const reply = await streamReply([{ role: "user", content: "Hello" }], (delta) => chunks.push(delta), { providerId: "claude" });
    assert.equal(reply, "Hello");
    assert.deepEqual(chunks, ["Hello"]);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});


test("generateReply falls back to the next configured provider and reports actual model", async () => {
  const keys = ["AI_PROVIDERS_JSON", "AI_FALLBACK_ORDER", "PRIMARY_TEST_KEY", "BACKUP_TEST_KEY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.AI_PROVIDERS_JSON = JSON.stringify([
    { id: "primary", name: "Primary", protocol: "openai-compatible", baseUrl: "https://primary.example/v1", apiKeyEnv: "PRIMARY_TEST_KEY", models: [{ id: "primary-model", name: "Primary model" }] },
    { id: "backup", name: "Backup", protocol: "openai-compatible", baseUrl: "https://backup.example/v1", apiKeyEnv: "BACKUP_TEST_KEY", models: [{ id: "backup-model", name: "Backup model" }] }
  ]);
  process.env.AI_FALLBACK_ORDER = "backup";
  process.env.PRIMARY_TEST_KEY = "primary-test-key";
  process.env.BACKUP_TEST_KEY = "backup-test-key";
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).startsWith("https://primary.example")) return new Response("upstream unavailable", { status: 503 });
    return new Response(JSON.stringify({ choices: [{ message: { content: "Backup answer" } }] }), { status: 200 });
  };
  try {
    const result = await (await import("../backend/services/ai-provider.js")).generateReplyWithMetadata(
      [{ role: "user", content: "Hello" }], { providerId: "primary", model: "primary-model" }
    );
    assert.equal(result.reply, "Backup answer");
    assert.equal(result.providerId, "backup");
    assert.equal(result.model, "backup-model");
    assert.equal(calls.length, 3);
    assert.match(calls[2].url, /backup\.example/);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});

test("streamReply falls back only before any text has been emitted", async () => {
  const keys = ["AI_PROVIDERS_JSON", "AI_FALLBACK_ORDER", "PRIMARY_TEST_KEY", "BACKUP_TEST_KEY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.AI_PROVIDERS_JSON = JSON.stringify([
    { id: "primary", name: "Primary", protocol: "openai-compatible", baseUrl: "https://primary.example/v1", apiKeyEnv: "PRIMARY_TEST_KEY", models: [{ id: "primary-model", name: "Primary model" }] },
    { id: "backup", name: "Backup", protocol: "openai-compatible", baseUrl: "https://backup.example/v1", apiKeyEnv: "BACKUP_TEST_KEY", models: [{ id: "backup-model", name: "Backup model" }] }
  ]);
  process.env.AI_FALLBACK_ORDER = "backup";
  process.env.PRIMARY_TEST_KEY = "primary-test-key";
  process.env.BACKUP_TEST_KEY = "backup-test-key";
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith("https://primary.example")) return new Response("upstream unavailable", { status: 503 });
    return new Response('data: {"choices":[{"delta":{"content":"Backup stream"}}]}\n\ndata: [DONE]\n\n', {
      status: 200, headers: { "content-type": "text/event-stream" }
    });
  };
  try {
    const { streamReplyWithMetadata } = await import("../backend/services/ai-provider.js");
    const chunks = [];
    const result = await streamReplyWithMetadata([{ role: "user", content: "Hello" }], (delta) => chunks.push(delta), { providerId: "primary" });
    assert.equal(result.reply, "Backup stream");
    assert.equal(result.providerId, "backup");
    assert.equal(result.model, "backup-model");
    assert.deepEqual(chunks, ["Backup stream"]);
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});


test("streamReply does not switch providers after partial output", async () => {
  const keys = ["AI_PROVIDERS_JSON", "AI_FALLBACK_ORDER", "PRIMARY_TEST_KEY", "BACKUP_TEST_KEY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.AI_PROVIDERS_JSON = JSON.stringify([
    { id: "primary", name: "Primary", protocol: "openai-compatible", baseUrl: "https://primary.example/v1", apiKeyEnv: "PRIMARY_TEST_KEY", models: [{ id: "primary-model", name: "Primary model" }] },
    { id: "backup", name: "Backup", protocol: "openai-compatible", baseUrl: "https://backup.example/v1", apiKeyEnv: "BACKUP_TEST_KEY", models: [{ id: "backup-model", name: "Backup model" }] }
  ]);
  process.env.AI_FALLBACK_ORDER = "backup";
  process.env.PRIMARY_TEST_KEY = "primary-test-key";
  process.env.BACKUP_TEST_KEY = "backup-test-key";
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Partial"}}]}\n\n'));
      },
      pull(controller) {
        controller.error(new Error("stream interrupted"));
      }
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
  };
  try {
    const { streamReplyWithMetadata } = await import("../backend/services/ai-provider.js");
    const chunks = [];
    await assert.rejects(
      streamReplyWithMetadata([{ role: "user", content: "Hello" }], (delta) => chunks.push(delta), { providerId: "primary" }),
      /stream interrupted/
    );
    assert.deepEqual(chunks, ["Partial"]);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});


test("comparison mode does not silently substitute a fallback provider", async () => {
  const keys = ["AI_PROVIDERS_JSON", "AI_FALLBACK_ORDER", "PRIMARY_TEST_KEY", "BACKUP_TEST_KEY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.AI_PROVIDERS_JSON = JSON.stringify([
    { id: "primary", name: "Primary", protocol: "openai-compatible", baseUrl: "https://primary.example/v1", apiKeyEnv: "PRIMARY_TEST_KEY", models: [{ id: "primary-model", name: "Primary model" }] },
    { id: "backup", name: "Backup", protocol: "openai-compatible", baseUrl: "https://backup.example/v1", apiKeyEnv: "BACKUP_TEST_KEY", models: [{ id: "backup-model", name: "Backup model" }] }
  ]);
  process.env.AI_FALLBACK_ORDER = "backup";
  process.env.PRIMARY_TEST_KEY = "primary-test-key";
  process.env.BACKUP_TEST_KEY = "backup-test-key";
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response("unavailable", { status: 503 });
  };
  try {
    const { generateReplyWithMetadata } = await import("../backend/services/ai-provider.js");
    await assert.rejects(
      generateReplyWithMetadata([{ role: "user", content: "Compare me" }], {
        providerId: "primary", model: "primary-model", allowFallback: false
      }),
      (error) => error.status === 503
    );
    assert.equal(calls.length, 2);
    assert.match(calls[0], /primary\.example/);
    assert.match(calls[1], /primary\.example/);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});


test("custom OpenAI-compatible provider uses its own server-side key and base URL", async () => {
  const keys = ["AI_PROVIDERS_JSON", "CUSTOM_GATEWAY_TEST_KEY"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.AI_PROVIDERS_JSON = JSON.stringify([{
    id: "custom-gateway",
    name: "Custom Gateway",
    protocol: "openai-compatible",
    baseUrl: "https://gateway.example/v1/",
    apiKeyEnv: "CUSTOM_GATEWAY_TEST_KEY",
    models: [{ id: "vendor/model-v2", name: "Gateway Model V2" }]
  }]);
  process.env.CUSTOM_GATEWAY_TEST_KEY = "server-only-test-secret";
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url: String(url), options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ choices: [{ message: { content: "Custom gateway reply" } }] }), { status: 200 });
  };
  try {
    const { generateReplyWithMetadata, getAvailableModels } = await import("../backend/services/ai-provider.js");
    const result = await generateReplyWithMetadata([{ role: "user", content: "Hello" }], {
      providerId: "custom-gateway", model: "vendor/model-v2", allowFallback: false
    });
    assert.equal(result.reply, "Custom gateway reply");
    assert.equal(result.providerId, "custom-gateway");
    assert.equal(result.model, "vendor/model-v2");
    assert.equal(request.url, "https://gateway.example/v1/chat/completions");
    assert.equal(request.options.headers.Authorization, "Bearer server-only-test-secret");
    assert.equal(request.body.model, "vendor/model-v2");
    const publicModels = getAvailableModels();
    assert.equal(publicModels[0].configured, true);
    assert.equal("baseUrl" in publicModels[0], false);
    assert.equal(JSON.stringify(publicModels).includes("server-only-test-secret"), false);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});

test("custom provider rejects URL query strings and duplicate provider IDs", async () => {
  const previous = process.env.AI_PROVIDERS_JSON;
  const { getAvailableModels } = await import("../backend/services/ai-provider.js");
  try {
    process.env.AI_PROVIDERS_JSON = JSON.stringify([{
      id: "bad-url", name: "Bad URL", baseUrl: "https://gateway.example/v1?token=unsafe",
      apiKeyEnv: "BAD_URL_TEST_KEY", models: [{ id: "m1", name: "Model 1" }]
    }]);
    assert.throws(() => getAvailableModels(), /query strings/i);
    process.env.AI_PROVIDERS_JSON = JSON.stringify([
      { id: "duplicate", name: "One", baseUrl: "https://one.example/v1", apiKeyEnv: "ONE_TEST_KEY", models: [{ id: "m1", name: "Model 1" }] },
      { id: "duplicate", name: "Two", baseUrl: "https://two.example/v1", apiKeyEnv: "TWO_TEST_KEY", models: [{ id: "m2", name: "Model 2" }] }
    ]);
    assert.throws(() => getAvailableModels(), /unique/i);
  } finally {
    if (previous === undefined) delete process.env.AI_PROVIDERS_JSON;
    else process.env.AI_PROVIDERS_JSON = previous;
  }
});

test("OpenAI-compatible provider receives validated multimodal image content as data URLs", async () => {
  await withProviderConfig(async () => {
    const originalFetch = globalThis.fetch;
    let payload;
    globalThis.fetch = async (_url, options) => {
      payload = JSON.parse(options.body);
      return new Response(JSON.stringify({ choices: [{ message: { content: "Image received" } }] }), { status: 200 });
    };
    try {
      const image = Buffer.from([137,80,78,71,13,10,26,10]).toString("base64");
      const reply = await generateReply([{
        role: "user",
        content: [{ type: "text", text: "Describe this image." }, { type: "image", mimeType: "image/png", data: image }]
      }]);
      assert.equal(reply, "Image received");
      assert.equal(payload.messages.at(-1).content[0].text, "Describe this image.");
      assert.equal(payload.messages.at(-1).content[1].image_url.url, "data:image/png;base64," + image);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});


test("provider model catalog exposes explicit vision capability and defaults to text-only", async () => {
  const previous = process.env.AI_PROVIDERS_JSON;
  const previousKey = process.env.VISION_TEST_KEY;
  try {
    process.env.VISION_TEST_KEY = "test-secret";
    process.env.AI_PROVIDERS_JSON = JSON.stringify([{
      id: "vision-provider", name: "Vision Provider", protocol: "openai-compatible",
      baseUrl: "https://vision.example/v1", apiKeyEnv: "VISION_TEST_KEY",
      models: [
        { id: "vision-model", name: "Vision model", vision: true },
        { id: "text-model", name: "Text model" }
      ]
    }]);
    const { getAvailableModels } = await import("../backend/services/ai-provider.js");
    const [provider] = getAvailableModels();
    assert.equal(provider.models[0].visionSupported, true);
    assert.equal(provider.models[1].visionSupported, false);
    assert.equal(JSON.stringify(provider).includes("test-secret"), false);
  } finally {
    if (previous === undefined) delete process.env.AI_PROVIDERS_JSON;
    else process.env.AI_PROVIDERS_JSON = previous;
    if (previousKey === undefined) delete process.env.VISION_TEST_KEY;
    else process.env.VISION_TEST_KEY = previousKey;
  }
});


test("account credential provider IDs use the same rules as the provider registry", () => {
  for (const id of ["a", "_custom", "custom-provider_2", "OPENAI"]) {
    assert.equal(validProviderId(id), true);
  }
  for (const id of ["", "x".repeat(41), "bad id", "bad/provider", null, 7]) {
    assert.equal(validProviderId(id), false);
  }
});
