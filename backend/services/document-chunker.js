const DEFAULT_CHUNK_SIZE = 1200;
const DEFAULT_OVERLAP = 150;
const MAX_CHUNKS = 200;

export function chunkDocumentText(text, {
  chunkSize = DEFAULT_CHUNK_SIZE,
  overlap = DEFAULT_OVERLAP,
  maxChunks = MAX_CHUNKS
} = {}) {
  if (typeof text !== "string" || !text.trim()) throw new TypeError("Document text is required.");
  if (!Number.isInteger(chunkSize) || chunkSize < 200 || chunkSize > 4000 ||
      !Number.isInteger(overlap) || overlap < 0 || overlap >= chunkSize ||
      !Number.isInteger(maxChunks) || maxChunks < 1 || maxChunks > MAX_CHUNKS) {
    throw new TypeError("Invalid document chunking limits.");
  }

  const normalized = text.replace(/\r\n?/g, "\n").trim();
  const chunks = [];
  let start = 0;
  while (start < normalized.length) {
    let end = Math.min(start + chunkSize, normalized.length);
    if (end < normalized.length) {
      const boundary = normalized.lastIndexOf("\n", end);
      const space = normalized.lastIndexOf(" ", end);
      const candidate = Math.max(boundary, space);
      if (candidate > start + Math.floor(chunkSize * 0.6)) end = candidate;
    }
    const content = normalized.slice(start, end).trim();
    if (content) chunks.push({ chunkIndex: chunks.length, content, charCount: content.length });
    if (chunks.length > maxChunks) {
      const error = new Error("Document creates too many chunks. Shorten the document before chunking.");
      error.code = "TOO_MANY_DOCUMENT_CHUNKS";
      throw error;
    }
    if (end >= normalized.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}
