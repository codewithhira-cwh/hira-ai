const STOP_WORDS = new Set([
  "a","an","and","are","as","at","be","but","by","for","from","how","i","in","is","it",
  "me","my","of","on","or","our","please","that","the","this","to","was","we","what",
  "when","where","which","who","why","with","you","your"
]);

function terms(value) {
  return (String(value || "").toLowerCase().match(/[a-z0-9][a-z0-9_-]{1,}/g) || [])
    .filter((term) => !STOP_WORDS.has(term));
}

export function rankDocumentChunks(chunks, query, {
  limit = 8,
  maxChars = 10000
} = {}) {
  if (!Array.isArray(chunks) || typeof query !== "string" ||
      !Number.isInteger(limit) || limit < 1 || limit > 12 ||
      !Number.isInteger(maxChars) || maxChars < 1 || maxChars > 12000) {
    throw new TypeError("Valid retrieval input and bounded limits are required.");
  }
  const queryTerms = [...new Set(terms(query))];
  if (!queryTerms.length) return [];
  const docs = chunks.map((chunk) => {
    const bodyTerms = terms(chunk.content);
    const frequencies = new Map();
    for (const term of bodyTerms) frequencies.set(term, (frequencies.get(term) || 0) + 1);
    return { chunk, frequencies, length: Math.max(1, bodyTerms.length) };
  });
  const documentFrequency = new Map();
  for (const term of queryTerms) {
    documentFrequency.set(term, docs.filter((doc) => doc.frequencies.has(term)).length);
  }
  const ranked = docs.map((doc) => {
    let score = 0;
    for (const term of queryTerms) {
      const frequency = doc.frequencies.get(term) || 0;
      if (!frequency) continue;
      const idf = Math.log(1 + (docs.length - (documentFrequency.get(term) || 0) + 0.5) /
        ((documentFrequency.get(term) || 0) + 0.5));
      const normalizedTf = (frequency * 2.2) / (frequency + 1.2 * (0.25 + 0.75 * doc.length / 180));
      score += idf * normalizedTf;
    }
    return { ...doc.chunk, score };
  }).filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || (a.chunkIndex ?? a.chunk_index ?? 0) - (b.chunkIndex ?? b.chunk_index ?? 0));
  const selected = [];
  let used = 0;
  for (const item of ranked) {
    const remaining = maxChars - used;
    if (remaining <= 0 || selected.length >= limit) break;
    const content = item.content.slice(0, remaining);
    if (!content.trim()) continue;
    selected.push({ ...item, content });
    used += content.length;
  }
  return selected;
}
