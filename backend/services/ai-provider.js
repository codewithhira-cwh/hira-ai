const SYSTEM_PROMPT = "You are HIRA AI, a helpful, accurate assistant. Be clear and practical. If you are unsure, say so.";

/**
 * OpenAI-compatible Chat Completions adapter.
 * Configure AI_BASE_URL, AI_API_KEY and AI_MODEL on the server.
 */
export async function generateReply(messages) {
  const apiKey = process.env.AI_API_KEY;
  const model = process.env.AI_MODEL;
  const baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\\/$/, "");

  if (!apiKey || !model) {
    const error = new Error("AI provider is not configured. Add AI_API_KEY and AI_MODEL to the server environment.");
    error.status = 503;
    throw error;
  }

  let endpoint;
  try {
    endpoint = new URL(`${baseUrl}/chat/completions`);
  } catch {
    const error = new Error("AI_BASE_URL is not a valid URL.");
    error.status = 500;
    throw error;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
      temperature: 0.7
    }),
    signal: AbortSignal.timeout(45000)
  });

  if (!response.ok) {
    // Do not forward provider response bodies; they may contain sensitive details.
    const error = new Error("The AI provider could not complete the request. Check the server configuration and provider account.");
    error.status = 502;
    throw error;
  }

  const data = await response.json();
  const reply = data?.choices?.[0]?.message?.content;
  if (typeof reply !== "string" || !reply.trim()) {
    const error = new Error("The AI provider returned an empty response.");
    error.status = 502;
    throw error;
  }
  return reply.trim();
}
