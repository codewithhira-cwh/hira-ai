const SYSTEM_PROMPT = "You are HIRA AI, a helpful, accurate assistant. Be clear and practical. If you are unsure, say so.";

function providerError(message, status = 502) {
  const error = new Error(message);
  error.status = status;
  return error;
}


function parseProviderRegistry() {
  const raw = process.env.AI_PROVIDERS_JSON;
  if (!raw) return [];
  let entries;
  try { entries = JSON.parse(raw); } catch { throw providerError("AI_PROVIDERS_JSON must contain valid JSON.", 500); }
  if (!Array.isArray(entries) || entries.length > 20) throw providerError("AI_PROVIDERS_JSON must be an array of at most 20 providers.", 500);
  return entries.filter((entry) =>
    entry && typeof entry.id === "string" && /^[a-z0-9_-]{1,40}$/i.test(entry.id) &&
    typeof entry.name === "string" && typeof entry.apiKeyEnv === "string" &&
    /^[A-Z][A-Z0-9_]{1,60}$/.test(entry.apiKeyEnv) &&
    typeof entry.baseUrl === "string" && Array.isArray(entry.models) && entry.models.length > 0 &&
    entry.models.length <= 50 && entry.models.every((model) =>
      model && typeof model.id === "string" && model.id.length <= 120 &&
      typeof model.name === "string" && model.name.length <= 80
    )
  );
}

export function getAvailableModels() {
  const providers = parseProviderRegistry();
  if (providers.length) return providers.map(({ id, name, models, apiKeyEnv }) => ({
    id, name, configured: Boolean(process.env[apiKeyEnv]),
    models: models.map(({ id: modelId, name: modelName }) => ({ id: modelId, name: modelName }))
  }));
  const legacyModel = process.env.AI_MODEL;
  return legacyModel ? [{
    id: "default", name: "Default provider", configured: Boolean(process.env.AI_API_KEY),
    models: [{ id: legacyModel, name: legacyModel }]
  }] : [];
}

function getProviderConfig(selection = {}) {
  const providers = parseProviderRegistry();
  if (providers.length) {
    const provider = providers.find((entry) => entry.id === (selection.providerId || providers[0].id));
    if (!provider) throw providerError("Selected AI provider is not available.", 400);
    const selectedModel = provider.models.find((entry) => entry.id === (selection.model || provider.models[0].id));
    if (!selectedModel) throw providerError("Selected AI model is not available for this provider.", 400);
    const apiKey = process.env[provider.apiKeyEnv];
    if (!apiKey) throw providerError("The selected AI provider is not configured on the server.", 503);
    let endpoint;
    try { endpoint = new URL(`${provider.baseUrl.replace(/\\/+$/, "")}/chat/completions`); }
    catch { throw providerError("The selected provider base URL is invalid.", 500); }
    if (endpoint.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(endpoint.hostname)) {
      throw providerError("Remote AI provider URLs must use HTTPS.", 500);
    }
    return { apiKey, model: selectedModel.id, endpoint, providerId: provider.id };
  }
  const apiKey = process.env.AI_API_KEY;
  const model = selection.model || process.env.AI_MODEL;
  const baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\\/+$/, "");
  if (!apiKey || !model) throw providerError("AI provider is not configured. Configure a server-side provider first.", 503);
  let endpoint;
  try { endpoint = new URL(`${baseUrl}/chat/completions`); }
  catch { throw providerError("AI_BASE_URL is not a valid URL.", 500); }
  if (endpoint.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(endpoint.hostname)) throw providerError("AI_BASE_URL must use HTTPS.", 500);
  return { apiKey, model, endpoint, providerId: "default" };
}

function requestPayload(model, messages, stream = false) {
  return {
    model,
    messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
    temperature: 0.7,
    stream
  };
}

function requestSignal(signal, timeoutMs) {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
}

async function callProvider(endpoint, apiKey, payload, signal, timeoutMs) {
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: \`Bearer \${apiKey}\`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: requestSignal(signal, timeoutMs)
    });
  } catch (error) {
    if (error?.name === "TimeoutError") {
      throw providerError("The AI provider took too long to respond. Please try again.", 504);
    }
    if (error?.name === "AbortError") throw error;
    throw providerError("Could not connect to the AI provider. Check the server network and provider settings.");
  }
  if (!response.ok) {
    if (response.status === 429) throw providerError("The AI provider is busy. Please wait and try again.", 429);
    if (response.status === 401 || response.status === 403) {
      throw providerError("The AI provider rejected the server credentials. Check the provider configuration.", 502);
    }
    throw providerError("The AI provider could not complete the request. Check the server configuration and provider account.");
  }
  return response;
}

/** OpenAI-compatible non-streaming Chat Completions adapter. */
export async function generateReply(messages, { signal, providerId, model: selectedModel } = {}) {
  const { apiKey, model, endpoint } = getProviderConfig({ providerId, model: selectedModel });
  const response = await callProvider(endpoint, apiKey, requestPayload(model, messages), signal, 45000);
  let data;
  try {
    data = await response.json();
  } catch (error) {
    if (error?.name === "TimeoutError") {
      throw providerError("The AI provider response timed out. Please try again.", 504);
    }
    throw providerError("The AI provider returned an invalid response.");
  }
  const reply = data?.choices?.[0]?.message?.content;
  if (typeof reply !== "string" || !reply.trim()) throw providerError("The AI provider returned an empty response.");
  return reply.trim();
}

function parseSseEvent(event) {
  const data = event.split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data || data === "[DONE]") return { done: data === "[DONE]" };
  try {
    return { payload: JSON.parse(data), done: false };
  } catch {
    return { done: false, invalid: true };
  }
}

function readDelta(payload) {
  const choice = payload?.choices?.[0];
  const content = choice?.delta?.content;
  const refusal = choice?.delta?.refusal;
  return typeof content === "string" ? content : typeof refusal === "string" ? refusal : "";
}

/** Streams text deltas from an OpenAI-compatible SSE endpoint. */
export async function streamReply(messages, onDelta, { signal, providerId, model: selectedModel } = {}) {
  const { apiKey, model, endpoint } = getProviderConfig({ providerId, model: selectedModel });
  const response = await callProvider(endpoint, apiKey, requestPayload(model, messages, true), signal, 90000);
  if (!response.body) throw providerError("The AI provider does not support streaming responses.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullReply = "";
  let finished = false;

  const consumeEvent = (event) => {
    const parsed = parseSseEvent(event);
    if (parsed.done) {
      finished = true;
      return;
    }
    if (parsed.invalid || !parsed.payload) return;
    const delta = readDelta(parsed.payload);
    if (delta) {
      fullReply += delta;
      onDelta(delta);
    }
  };

  try {
    while (!finished) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || "";
      for (const event of events) {
        consumeEvent(event);
        if (finished) break;
      }
    }

    buffer += decoder.decode();
    if (!finished && buffer.trim()) consumeEvent(buffer);
  } catch (error) {
    if (error?.name === "TimeoutError") {
      throw providerError("The AI provider stream timed out. Please try again.", 504);
    }
    throw error;
  } finally {
    if (!finished) {
      try { await reader.cancel(); } catch { /* The stream may already be closed. */ }
    }
    reader.releaseLock();
  }

  if (!fullReply.trim()) throw providerError("The AI provider returned an empty response.");
  return fullReply.trim();
}
