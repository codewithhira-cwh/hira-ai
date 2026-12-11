import test from "node:test";
import assert from "node:assert/strict";
import { cosineSimilarity, rankChunksByEmbedding, isLocalEmbeddingConfigured } from "../backend/services/local-embeddings.js";

test("cosine similarity ranks semantically closest vectors", () => {
  const query = [1,0,0,0,0,0,0,0];
  assert.equal(cosineSimilarity(query, [1,0,0,0,0,0,0,0]), 1);
  assert.equal(cosineSimilarity(query, [0,1,0,0,0,0,0,0]), 0);
  assert.equal(cosineSimilarity(query, [1,0]), null);
});

test("embedding retrieval selects nearest passages within character budget", () => {
  const query = [1,0,0,0,0,0,0,0];
  const chunks = [
    { chunk_index: 0, content: "Unrelated section.", embedding: [0,1,0,0,0,0,0,0] },
    { chunk_index: 1, content: "Relevant semantic passage.", embedding: [0.99,0.01,0,0,0,0,0,0] }
  ];
  const ranked = rankChunksByEmbedding(chunks, query, { limit: 2, maxChars: 100 });
  assert.equal(ranked[0].chunk_index, 1);
  assert.ok(ranked[0].score > ranked[1].score);
});

test("embedding retrieval enforces bounds and rejects invalid vectors", () => {
  assert.throws(() => rankChunksByEmbedding([], [], { limit: 99 }), /bounded limits/);
  assert.equal(cosineSimilarity([NaN,0,0,0,0,0,0,0], [1,0,0,0,0,0,0,0]), null);
});

test("local embeddings are disabled unless configured for a loopback service", () => {
  const previousUrl = process.env.EMBEDDING_BASE_URL;
  const previousModel = process.env.EMBEDDING_MODEL;
  delete process.env.EMBEDDING_BASE_URL;
  process.env.EMBEDDING_MODEL = "nomic-embed-text";
  assert.equal(isLocalEmbeddingConfigured(), false);
  process.env.EMBEDDING_BASE_URL = "http://127.0.0.1:11434";
  assert.equal(isLocalEmbeddingConfigured(), true);
  process.env.EMBEDDING_BASE_URL = "https://example.com";
  assert.equal(isLocalEmbeddingConfigured(), false);
  if (previousUrl === undefined) delete process.env.EMBEDDING_BASE_URL;
  else process.env.EMBEDDING_BASE_URL = previousUrl;
  if (previousModel === undefined) delete process.env.EMBEDDING_MODEL;
  else process.env.EMBEDDING_MODEL = previousModel;
});
