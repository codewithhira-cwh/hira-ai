import test from "node:test";
import assert from "node:assert/strict";
import { chunkDocumentText } from "../backend/services/document-chunker.js";

test("document chunker returns bounded overlapping chunks in stable order", () => {
  const source = Array.from({ length: 80 }, (_, index) => `Paragraph ${index}: HIRA AI document content.`).join("\n");
  const chunks = chunkDocumentText(source, { chunkSize: 300, overlap: 40 });
  assert.ok(chunks.length > 1);
  assert.deepEqual(chunks.map((chunk) => chunk.chunkIndex), chunks.map((_, index) => index));
  assert.ok(chunks.every((chunk) => chunk.content.length <= 300 && chunk.charCount === chunk.content.length));
  assert.ok(chunks.some((chunk, index) => index > 0 && source.includes(chunk.content)));
});

test("document chunker normalizes line endings and handles a short document", () => {
  const chunks = chunkDocumentText("  First line.\r\nSecond line.  ");
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].content, "First line.\nSecond line.");
});

test("document chunker rejects invalid limits and excessive chunk counts", () => {
  assert.throws(() => chunkDocumentText("text", { chunkSize: 100 }), /limits/);
  const source = "x".repeat(200000);
  assert.throws(() => chunkDocumentText(source, { chunkSize: 200, overlap: 0 }), /too many chunks/i);
});
