const SYSTEM_PROMPT = "You are HIRA AI, a helpful, accurate assistant. Be clear and practical. If you are unsure, say so.";

function providerError(message, status = 502) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function getProviderConfig() {
  const apiKey = process.env.AI_API_KEY;
  const model = process.env.AI_MODEL;
  const baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\\/+$/, "");
  if (!apiKey || !model) {
    throw providerError("AI provider is not configured. Add AI_API_KEY and AI_MODEL to the server environment.", 503);
  }
  let endpoint;
  try {
    endpoint = new URL(`${baseUrl}/chat/completions`);
  } catch {
    throw providerError("AI_BASE_URL is not a valid URL.", 500);
  }
  if (endpoint.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(endpoint.hostname)) {
    throw providerError("AI_BASE_URL must use HTTPS.", 500);
  }
  return { apiKey, model, endpoint };
}

function requestPayload(model, messages, stream = false) {
  return {
    model,
    messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
    temperature: 0.7,
    stream
  };
}

/** OpenAI-compatible non-streaming Chat Completions adapter. */
export async function generateReply(messages, { signal } = {}) {
  const { apiKey, model, endpoint } = getProviderConfig();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(requestPayload(model, messages)),
    signal: signal || AbortSignal.timeout(45000)
  });
  if (!response.ok) throw providerError("The AI provider could not complete the request. Check the server configuration and provider account.");
  const data = await response.json();
  const reply = data?.choices?.[0]?.message?.content;
  if (typeof reply !== "string" || !reply.trim()) throw providerError("The AI provider returned an empty response.");
  return reply.trim();
}

/** Streams text deltas from an OpenAI-compatible SSE endpoint. */
export async function streamReply(messages, onDelta, { signal } = {}) {
  const { apiKey, model, endpoint } = getProviderConfig();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(requestPayload(model, messages, true)),
    signal: signal || AbortSignal.timeout(90000)
  });
  if (!response.ok) throw providerError("The AI provider could not complete the request. Check the server configuration and provider account.");
  if (!response.body) throw providerError("The AI provider does not support streaming responses.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullReply = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop() || "";
      for (const event of events) {
        for (const line of event.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") return fullReply;
          let parsed;
          try { parsed = JSON.parse(payload); } catch { continue; }
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (typeof delta === "string" && delta) {
            fullReply += delta;
            onDelta(delta);
          }
          const providerMessage = parsed?.choices?.[0]?.delta?.refusal;
          if (typeof providerMessage === "string" && providerMessage) {
            fullReply += providerMessage;
            onDelta(providerMessage);
          }
        }
      }
    }
    if (buffer.trim().startsWith("data:")) {
      const payload = buffer.trim().slice(5).trim();
      if (payload && payload !== "[DONE]") {
        try {
          const delta = JSON.parse(payload)?.choices?.[0]?.delta?.content;
          if (typeof delta === "string" && delta) { fullReply += delta; onDelta(delta); }
        } catch { /* Ignore an incomplete final SSE frame. */ }
      }
    }
  } finally {
    reader.releaseLock();
  }
  if (!fullReply.trim()) throw providerError("The AI provider returned an empty response.");
  return fullReply.trim();
}
