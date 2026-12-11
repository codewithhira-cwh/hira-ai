import test from "node:test";
import assert from "node:assert/strict";
import { inspectFileBuffer, safeOriginalName, MAX_FILE_BYTES } from "../backend/services/file-storage.js";

test("file validator accepts a basic PDF signature with an EOF marker", () => {
  const bytes = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF");
  assert.equal(inspectFileBuffer(bytes, ".pdf").mime, "application/pdf");
});

test("file validator accepts UTF-8 plain text and rejects malformed text", () => {
  assert.equal(inspectFileBuffer(Buffer.from("HIRA AI notes ✓\n", "utf8"), ".txt").mime, "text/plain");
  assert.throws(() => inspectFileBuffer(Buffer.from([0xc3, 0x28]), ".txt"), /UTF-8/);
  assert.throws(() => inspectFileBuffer(Buffer.from([0x41, 0x00, 0x42]), ".txt"), /control characters/);
});

test("file validator checks DOCX ZIP signature and required package entries", () => {
  const header = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
  const bytes = Buffer.concat([header, Buffer.from("[Content_Types].xml word/document.xml")]);
  assert.equal(inspectFileBuffer(bytes, ".docx").mime, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.throws(() => inspectFileBuffer(Buffer.from("not a docx"), ".docx"), /valid DOCX/);
});

test("file validator rejects unsupported types and oversized uploads", () => {
  assert.throws(() => inspectFileBuffer(Buffer.from("x"), ".exe"), /Only PDF/);
  assert.throws(() => inspectFileBuffer(Buffer.alloc(MAX_FILE_BYTES + 1), ".txt"), /10 MB/);
});

test("original filenames are reduced to safe display names", () => {
  assert.equal(safeOriginalName("../../private\\notes?.txt"), "notes_.txt");
  assert.equal(safeOriginalName(""), "uploaded-file");
});
