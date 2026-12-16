const SYSTEM_PROMPT = "You are HIRA AI, a helpful, accurate assistant. Be clear and practical. If you are unsure, say so.";

function providerError(message, status = 502) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const ALLOWED_PROTOCOLS = new Set(["openai-compatible", "gemini", "anthropic"]);

function parseProviderRegistry() {
  const raw = process.env.AI_PROVIDERS_JSON;
  if (!raw) return [];
  let entries;
  try { entries = JSON.parse(raw); }
  catch { throw providerError("AI_PROVIDERS_JSON must contain valid JSON.", 500); }
  if (!Array.isArray(entries) || entries.length > 20) throw providerError("AI_PROVIDERS_JSON must be an array of at most 20 providers.", 500);
  const providerIds = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry.id !== "string" || !/^[a-z0-9_-]{1,40}$/i.test(entry.id) ||
      typeof entry.name !== "string" || !entry.name.trim() || entry.name.length > 80 ||
      typeof entry.apiKeyEnv !== "string" || !/^[A-Z][A-Z0-9_]{1,60}$/.test(entry.apiKeyEnv) ||
      !Array.isArray(entry.models) || !entry.models.length || entry.models.length > 50 ||
      !entry.models.every((model) => model && typeof model.id === "string" && /^[a-zA-Z0-9._:/-]{1,120}$/.test(model.id) &&
        typeof model.name === "string" && model.name.trim().length > 0 && model.name.length <= 80 &&
        (model.vision === undefined || typeof model.vision === "boolean"))) {
      throw providerError("An AI provider registry entry is invalid.", 500);
    }
    if (providerIds.has(entry.id)) throw providerError("AI provider IDs must be unique.", 500);
    providerIds.add(entry.id);
    const modelIds = entry.models.map((model) => model.id);
    if (new Set(modelIds).size !== modelIds.length) throw providerError("Model IDs must be unique within each provider.", 500);
    entry.protocol ||= "openai-compatible";
    if (!ALLOWED_PROTOCOLS.has(entry.protocol)) throw providerError("An AI provider uses an unsupported protocol.", 500);
    if (entry.protocol === "openai-compatible") {
      if (typeof entry.baseUrl !== "string" || !entry.baseUrl.trim()) {
        throw providerError("OpenAI-compatible providers require a baseUrl.", 500);
      }
      safeEndpoint(entry.baseUrl, "/chat/completions");
    }
  }
  return entries;
}

export function getAvailableModels() {
  const providers = parseProviderRegistry();
  if (providers.length) return providers.map(({ id, name, models, apiKeyEnv, protocol }) => ({
    id, name, protocol, configured: Boolean(process.env[apiKeyEnv]),
    models: models.map(({ id: modelId, name: modelName, vision }) => ({ id: modelId, name: modelName, visionSupported: vision === true }))
  }));
  const legacyModel = process.env.AI_MODEL;
  return legacyModel ? [{
    id: "default", name: "Default provider", protocol: "openai-compatible",
    configured: Boolean(process.env.AI_API_KEY), models: [{ id: legacyModel, name: legacyModel, visionSupported: false }]
  }] : [];
}

function safeEndpoint(value, suffix) {
  let base;
  try { base = new URL(value); }
  catch { throw providerError("The AI provider URL is invalid.", 500); }
  const localHttp = base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname);
  if (base.username || base.password || base.search || base.hash ||
    (base.protocol !== "https:" && !localHttp)) {
    throw providerError("Remote AI provider URLs must use HTTPS and cannot contain credentials, query strings, or fragments.", 500);
  }
  while (base.pathname.endsWith("/")) base.pathname = base.pathname.slice(0, -1);
  base.pathname += suffix;
  return base;
}

function getProviderConfig(selection = {}, apiKeyOverride = null) {
  const providers = parseProviderRegistry();
  if (providers.length) {
    const provider = providers.find((entry) => entry.id === (selection.providerId || providers[0].id));
    if (!provider) throw providerError("Selected AI provider is not available.", 400);
    const selectedModel = provider.models.find((entry) => entry.id === (selection.model || provider.models[0].id));
    if (!selectedModel) throw providerError("Selected AI model is not available for this provider.", 400);
    const apiKey = apiKeyOverride || process.env[provider.apiKeyEnv];
    if (!apiKey) throw providerError("The selected AI provider is not configured on the server or account.", 503);
    let endpoint;
    if (provider.protocol === "gemini") {
      endpoint = safeEndpoint(provider.baseUrl || "https://generativelanguage.googleapis.com/v1beta", `/models/${encodeURIComponent(selectedModel.id)}`);
    } else if (provider.protocol === "anthropic") {
      endpoint = safeEndpoint(provider.baseUrl || "https://api.anthropic.com/v1", "/messages");
    } else {
      endpoint = safeEndpoint(provider.baseUrl, "/chat/completions");
    }
    return { apiKey, model: selectedModel.id, endpoint, providerId: provider.id, protocol: provider.protocol };
  }
  if (apiKeyOverride) throw providerError("Account credentials require a registered provider.", 400);
  const apiKey = process.env.AI_API_KEY;
  const configuredModel = process.env.AI_MODEL;
  if (selection.model && selection.model !== configuredModel) {
    throw providerError("Selected AI model is not available for this provider.", 400);
  }
  const model = configuredModel;
  if (!apiKey || !model) throw providerError("AI provider is not configured. Configure a server-side provider first.", 503);
  const baseUrl = process.env.AI_BASE_URL || "https://api.openai.com/v1";
  return { apiKey, model, endpoint: safeEndpoint(baseUrl, "/chat/completions"), providerId: "default", protocol: "openai-compatible" };
}


function getProviderConfigs(selection = {}, apiKeyOverride = null) {
  const providers = parseProviderRegistry();
  if (!providers.length) {
    if (apiKeyOverride) throw providerError("Account credentials require a registered provider.", 400);
    return [getProviderConfig(selection)];
  }

  const primaryId = selection.providerId || providers[0].id;
  const primary = providers.find((entry) => entry.id === primaryId);
  if (!primary) throw providerError("Selected AI provider is not available.", 400);
  const primaryModel = selection.model || primary.models[0].id;
  if (!primary.models.some((entry) => entry.id === primaryModel)) {
    throw providerError("Selected AI model is not available for this provider.", 400);
  }

  const fallbackIds = (process.env.AI_FALLBACK_ORDER || "").split(",").map((id) => id.trim()).filter(Boolean);
  if (fallbackIds.some((id) => !/^[a-z0-9_-]{1,40}$/i.test(id))) {
    throw providerError("AI_FALLBACK_ORDER contains an invalid provider ID.", 500);
  }
  const ordered = [primary, ...fallbackIds.map((id) => {
    const provider = providers.find((entry) => entry.id === id);
    if (!provider) throw providerError("AI_FALLBACK_ORDER references an unknown provider.", 500);
    return provider;
  })];
  const seen = new Set();
  const configs = [];
  for (const provider of ordered) {
    if (seen.has(provider.id)) continue;
    seen.add(provider.id);
    const apiKey = provider.id === primary.id && apiKeyOverride ? apiKeyOverride : process.env[provider.apiKeyEnv];
    if (!apiKey) continue;
    const model = provider.id === primary.id ? primaryModel : provider.models[0].id;
    configs.push(getProviderConfig({ providerId: provider.id, model }, provider.id === primary.id ? apiKeyOverride : null));
  }
  if (!configs.length) throw providerError("No selected or fallback AI provider is configured on the server.", 503);
  return configs;
}

function canFallback(error, signal) {
  if (signal?.aborted || error?.name === "AbortError") return false;
  return [429, 502, 503, 504].includes(error?.status);
}

function requestSignal(signal, timeoutMs) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
}

function providerRequest(config, messages, stream = false) {
  const { protocol, model, endpoint, apiKey } = config;
  const savedContext = messages.filter(({ role }) => role === "system").map(({ content }) => content);
  const conversationMessages = messages.filter(({ role }) => role !== "system");
  const systemPrompt = [SYSTEM_PROMPT, ...savedContext].join("\n\n");
  const partsFor = (content) => {
    if (typeof content === "string") return [{ type: "text", text: content }];
    if (!Array.isArray(content)) throw providerError("The message content format is invalid.", 400);
    return content.map((part) => {
      if (part?.type === "text" && typeof part.text === "string") return { type: "text", text: part.text };
      if (part?.type === "image" && ["image/jpeg", "image/png", "image/webp"].includes(part.mimeType) &&
          typeof part.data === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(part.data)) {
        return { type: "image", mimeType: part.mimeType, data: part.data };
      }
      throw providerError("The message contains an unsupported image or content part.", 400);
    });
  };
  if (protocol === "gemini") {
    const url = new URL(endpoint);
    url.pathname += stream ? ":streamGenerateContent" : ":generateContent";
    if (stream) url.searchParams.set("alt", "sse");
    return {
      url, headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: conversationMessages.map(({ role, content }) => ({
          role: role === "assistant" ? "model" : "user",
          parts: partsFor(content).map((part) => part.type === "image"
            ? { inlineData: { mimeType: part.mimeType, data: part.data } }
            : { text: part.text })
        })),
        generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
      }
    };
  }
  if (protocol === "anthropic") {
    return {
      url: endpoint,
      headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: {
        model, max_tokens: 2048, temperature: 0.7, stream,
        system: systemPrompt,
        messages: conversationMessages.map(({ role, content }) => ({
          role: role === "assistant" ? "assistant" : "user",
          content: typeof content === "string" ? content : partsFor(content).map((part) => part.type === "image"
            ? { type: "image", source: { type: "base64", media_type: part.mimeType, data: part.data } }
            : { type: "text", text: part.text })
        }))
      }
    };
  }
  return {
    url: endpoint,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: { model, messages: [{ role: "system", content: systemPrompt }, ...conversationMessages.map(({ role, content }) => ({
      role, content: typeof content === "string" ? content : partsFor(content).map((part) => part.type === "image"
        ? { type: "image_url", image_url: { url: "data:" + part.mimeType + ";base64," + part.data } }
        : { type: "text", text: part.text })
    }))], temperature: 0.7, stream }
  };
}

async function callProvider(config, messages, stream, signal, timeoutMs) {
  const request = providerRequest(config, messages, stream);
  let response;
  try {
    response = await fetch(request.url, {
      method: "POST", headers: request.headers, body: JSON.stringify(request.body),
      signal: requestSignal(signal, timeoutMs)
    });
  } catch (error) {
    if (error?.name === "TimeoutError") throw providerError("The AI provider took too long to respond. Please try again.", 504);
    if (error?.name === "AbortError") throw error;
    throw providerError("Could not connect to the AI provider. Check the server network and provider settings.");
  }
  if (!response.ok) {
    let upstream = null;
    try { upstream = await response.clone().json(); } catch { /* Provider may return non-JSON errors. */ }
    const upstreamMessage = typeof upstream?.error?.message === "string"
      ? upstream.error.message.replace(/[\\r\\n]+/g, " ").slice(0, 240)
      : "";
    console.error("[HIRA AI upstream]", JSON.stringify({
      provider: config.providerId,
      model: config.model,
      httpStatus: response.status,
      providerCode: upstream?.error?.status || upstream?.error?.code || null,
      providerMessage: upstreamMessage || null
    }));
    const retryAfterValue = response.headers.get("retry-after");
    const parsedRetryAfterSeconds = Number(retryAfterValue);
    const retryAfterSeconds = retryAfterValue?.trim() && Number.isFinite(parsedRetryAfterSeconds) && parsedRetryAfterSeconds >= 0
      ? parsedRetryAfterSeconds
      : null;
    const retryAfterDate = retryAfterValue && retryAfterSeconds === null ? Date.parse(retryAfterValue) : NaN;
    const retryAfterMs = retryAfterSeconds !== null
      ? Math.round(retryAfterSeconds * 1000)
      : Number.isFinite(retryAfterDate) ? Math.max(0, retryAfterDate - Date.now()) : null;
    const makeUpstreamError = (message, status) => {
      const error = providerError(message, status);
      if (retryAfterMs !== null) error.retryAfterMs = Math.min(retryAfterMs, 5000);
      return error;
    };
    if (response.status === 429) throw makeUpstreamError("The AI provider is busy. Please wait and try again.", 429);
    if (response.status === 401 || response.status === 403) throw providerError("The AI provider rejected the server credentials. Check the provider configuration.", 502);
    if ([502, 503, 504].includes(response.status)) throw makeUpstreamError("The AI provider could not complete the request. Check the server configuration and provider account.", response.status);
    throw providerError("The AI provider could not complete the request. Check the server configuration and provider account.", 502);
  }
  return response;
}

async function callProviderWithRetry(config, messages, stream, signal, timeoutMs) {
  const maxAttempts = 2;
  const baseDelayMs = 350;
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await callProvider(config, messages, stream, signal, timeoutMs);
    } catch (error) {
      lastError = error;
      const retryable = [429, 503, 504].includes(error?.status);
      if (!retryable || attempt === maxAttempts || signal?.aborted) throw error;

      const exponentialDelayMs = baseDelayMs * (2 ** (attempt - 1));
      const delayMs = Number.isFinite(error.retryAfterMs)
        ? Math.max(0, Math.min(error.retryAfterMs, 5000))
        : exponentialDelayMs;
      console.warn("[HIRA AI provider retry]", JSON.stringify({
        provider: config.providerId,
        model: config.model,
        attempt,
        nextAttempt: attempt + 1,
        delayMs,
        status: error.status
      }));
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (signal?.aborted) throw signal.reason || new DOMException("The operation was aborted.", "AbortError");
    }
  }

  throw lastError;
}

function extractReply(data, protocol) {
  if (protocol === "gemini") return data?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("");
  if (protocol === "anthropic") return data?.content?.filter((part) => part.type === "text").map((part) => part.text).join("");
  return data?.choices?.[0]?.message?.content;
}


export async function generateReplyWithMetadata(messages, { signal, providerId, model: selectedModel, allowFallback = true, apiKeyOverride = null } = {}) {
  const configs = apiKeyOverride
    ? [getProviderConfig({ providerId, model: selectedModel }, apiKeyOverride)]
    : allowFallback ? getProviderConfigs({ providerId, model: selectedModel }) : [getProviderConfig({ providerId, model: selectedModel })];
  let lastError;
  for (const config of configs) {
    try {
      const response = await callProviderWithRetry(config, messages, false, signal, 45000);
      let data;
      try { data = await response.json(); }
      catch (error) {
        if (error?.name === "TimeoutError") throw providerError("The AI provider response timed out. Please try again.", 504);
        throw providerError("The AI provider returned an invalid response.");
      }
      const reply = extractReply(data, config.protocol);
      if (typeof reply !== "string" || !reply.trim()) throw providerError("The AI provider returned an empty response.");
      return { reply: reply.trim(), providerId: config.providerId, model: config.model };
    } catch (error) {
      lastError = error;
      if (!canFallback(error, signal)) throw error;
    }
  }
  throw lastError || providerError("No configured AI provider is available.", 503);
}

export async function generateReply(messages, options = {}) {
  return (await generateReplyWithMetadata(messages, options)).reply;
}

function parseSseEvent(event) {
  const lines = event.split(/\r?\n/);
  const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
  const type = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
  if (!data || data === "[DONE]") return { done: data === "[DONE]" || type === "message_stop" };
  try { return { payload: JSON.parse(data), type, done: false }; }
  catch { return { invalid: true, done: false }; }
}

function readStreamDelta(parsed, protocol) {
  const payload = parsed.payload;
  if (protocol === "gemini") return payload?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "";
  if (protocol === "anthropic") return parsed.type === "content_block_delta" && payload?.delta?.type === "text_delta" ? payload.delta.text || "" : "";
  const choice = payload?.choices?.[0];
  return typeof choice?.delta?.content === "string" ? choice.delta.content :
    typeof choice?.delta?.refusal === "string" ? choice.delta.refusal : "";
}


async function streamWithConfig(config, messages, onDelta, signal) {
  const response = await callProviderWithRetry(config, messages, true, signal, 90000);
  if (!response.body) throw providerError("The AI provider does not support streaming responses.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullReply = "";
  let emitted = false;
  let finished = false;
  const consumeEvent = (event) => {
    const parsed = parseSseEvent(event);
    if (parsed.done) { finished = true; return; }
    if (parsed.invalid || !parsed.payload) return;
    const delta = readStreamDelta(parsed, config.protocol);
    if (delta) { fullReply += delta; emitted = true; onDelta(delta); }
    if (config.protocol === "anthropic" && parsed.type === "message_stop") finished = true;
  };
  try {
    while (!finished) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || "";
      for (const event of events) { consumeEvent(event); if (finished) break; }
    }
    buffer += decoder.decode();
    if (!finished && buffer.trim()) consumeEvent(buffer);
  } catch (error) {
    if (error?.name === "TimeoutError") {
      const timeoutError = providerError("The AI provider stream timed out. Please try again.", 504);
      timeoutError.hiraStreamEmitted = emitted;
      throw timeoutError;
    }
    error.hiraStreamEmitted = emitted;
    throw error;
  } finally {
    if (!finished) { try { await reader.cancel(); } catch { /* Stream may already be closed. */ } }
    reader.releaseLock();
  }
  if (!fullReply.trim()) {
    const error = providerError("The AI provider returned an empty response.");
    error.hiraStreamEmitted = emitted;
    throw error;
  }
  return { reply: fullReply.trim(), emitted };
}

export async function streamReplyWithMetadata(messages, onDelta, { signal, providerId, model: selectedModel, apiKeyOverride = null } = {}) {
  const configs = apiKeyOverride
    ? [getProviderConfig({ providerId, model: selectedModel }, apiKeyOverride)]
    : getProviderConfigs({ providerId, model: selectedModel });
  let lastError;
  for (const config of configs) {
    try {
      const result = await streamWithConfig(config, messages, onDelta, signal);
      return { reply: result.reply, providerId: config.providerId, model: config.model };
    } catch (error) {
      lastError = error;
      if (error.hiraStreamEmitted || !canFallback(error, signal)) throw error;
    }
  }
  throw lastError || providerError("No configured AI provider is available.", 503);
}

export async function streamReply(messages, onDelta, options = {}) {
  return (await streamReplyWithMetadata(messages, onDelta, options)).reply;
}
