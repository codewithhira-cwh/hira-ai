const DEFAULT_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_MODEL = "nomic-embed-text";
const TIMEOUT_MS = 15000;
const MAX_BATCH = 200;

function configuredEndpoint() {
  const raw = process.env.EMBEDDING_BASE_URL || DEFAULT_BASE_URL;
  let url;
  try { url = new URL(raw); } catch { return null; }
  const localHosts = new Set(["127.0.0.1", "localhost", "::1"]);
  if (url.protocol !== "http:" || !localHosts.has(url.hostname) ||
      url.username || url.password || url.search || url.hash) return null;
  return url.toString().replace(/\/$/, "");
}

export function isLocalEmbeddingConfigured() {
  return Boolean(configuredEndpoint() && (process.env.EMBEDDING_MODEL || DEFAULT_MODEL));
}

export async function createLocalEmbeddings(texts) {
  if (!Array.isArray(texts) || texts.length < 1 || texts.length > MAX_BATCH ||
      !texts.every((item) => typeof item === "string" && item.length > 0 && item.length <= 4000)) {
    throw new TypeError("Embedding input must contain 1–200 bounded text items.");
  }
  const endpoint = configuredEndpoint();
  if (!endpoint) return null;
  const model = process.env.EMBEDDING_MODEL || DEFAULT_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(endpoint + "/api/embed", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, input: texts }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error("Local embedding service returned HTTP " + response.status);
    const payload = await response.json();
    const vectors = payload.embeddings;
    if (!Array.isArray(vectors) || vectors.length !== texts.length ||
        !vectors.every((vector) => Array.isArray(vector) && vector.length >= 8 &&
          vector.length <= 8192 && vector.every((value) => Number.isFinite(value)))) {
      throw new Error("Local embedding service returned invalid vectors.");
    }
    return { model, vectors };
  } finally {
    clearTimeout(timer);
  }
}

export function cosineSimilarity(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length ||
      left.length < 8 || left.length > 8192) return null;
  let dot = 0, leftNorm = 0, rightNorm = 0;
  for (let i = 0; i < left.length; i++) {
    if (!Number.isFinite(left[i]) || !Number.isFinite(right[i])) return null;
    dot += left[i] * right[i];
    leftNorm += left[i] * left[i];
    rightNorm += right[i] * right[i];
  }
  if (!leftNorm || !rightNorm) return null;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

export function rankChunksByEmbedding(chunks, queryVector, { limit = 8, maxChars = 10000 } = {}) {
  if (!Array.isArray(chunks) || !Array.isArray(queryVector) ||
      !Number.isInteger(limit) || limit < 1 || limit > 12 ||
      !Number.isInteger(maxChars) || maxChars < 1 || maxChars > 12000) {
    throw new TypeError("Valid embedding retrieval input and bounded limits are required.");
  }
  const ranked = chunks.map((chunk) => ({
    ...chunk,
    score: cosineSimilarity(queryVector, chunk.embedding)
  })).filter((chunk) => chunk.score !== null)
    .sort((a, b) => b.score - a.score || (a.chunk_index ?? 0) - (b.chunk_index ?? 0));
  const selected = [];
  let used = 0;
  for (const item of ranked) {
    if (selected.length >= limit || used >= maxChars) break;
    const content = item.content.slice(0, maxChars - used);
    if (!content.trim()) continue;
    selected.push({ ...item, content });
    used += content.length;
  }
  return selected;
}
