import test from "node:test";
import assert from "node:assert/strict";
import { rankDocumentChunks } from "../backend/services/document-retrieval.js";

test("retrieval ranks passages containing the user's key terms first", () => {
  const chunks = [
    { file_id: "a", chunk_index: 0, content: "The garden contains roses and tulips." },
    { file_id: "b", chunk_index: 2, content: "PostgreSQL database migrations create owner scoped document chunks." },
    { file_id: "b", chunk_index: 3, content: "A user account can store private file metadata." }
  ];
  const ranked = rankDocumentChunks(chunks, "How do PostgreSQL document chunks and private file metadata work?");
  assert.equal(ranked[0].chunk_index, 2);
  assert.ok(ranked[0].score > ranked[1].score);
});

test("retrieval enforces result count and character budgets", () => {
  const chunks = Array.from({ length: 12 }, (_, index) => ({
    chunkIndex: index, content: "HIRA AI document retrieval source content ".repeat(20)
  }));
  const ranked = rankDocumentChunks(chunks, "HIRA AI document retrieval", { limit: 3, maxChars: 500 });
  assert.ok(ranked.length >= 1 && ranked.length <= 3);
  assert.ok(ranked.reduce((sum, item) => sum + item.content.length, 0) <= 500);
});

test("retrieval returns no results for empty or stopword-only queries", () => {
  const chunks = [{ chunkIndex: 0, content: "Private document information." }];
  assert.deepEqual(rankDocumentChunks(chunks, "the and is"), []);
  assert.deepEqual(rankDocumentChunks(chunks, ""), []);
});

test("retrieval rejects unbounded limits", () => {
  assert.throws(() => rankDocumentChunks([], "query", { limit: 99 }), /bounded limits/);
});
