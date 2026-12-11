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


import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { extractDocumentText, MAX_EXTRACTED_CHARS } from "../backend/services/document-extractor.js";

test("TXT extraction reads only the supplied private storage key and normalizes text", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "hira-ai-extract-"));
  const previous = process.env.FILE_STORAGE_DIR;
  process.env.FILE_STORAGE_DIR = directory;
  const storageKey = "123e4567-e89b-42d3-a456-426614174000.txt";
  try {
    const content = "  HIRA AI notes  \\r\\n\\r\\nDocument text.  ";
    await writeFile(path.join(directory, storageKey), content, { mode: 0o600 });
    const result = await extractDocumentText({
      storage_key: storageKey,
      mime_type: "text/plain",
      file_size: Buffer.byteLength(content)
    });
    assert.equal(result.extractedText, "HIRA AI notes\\n\\nDocument text.");
    assert.equal(result.extractedChars, result.extractedText.length);
  } finally {
    if (previous === undefined) delete process.env.FILE_STORAGE_DIR;
    else process.env.FILE_STORAGE_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});

test("extraction rejects path traversal and unsupported document types", async () => {
  await assert.rejects(
    extractDocumentText({ storage_key: "../secret.txt", mime_type: "text/plain", file_size: 1 }),
    /invalid/
  );
  await assert.rejects(
    extractDocumentText({ storage_key: "123e4567-e89b-42d3-a456-426614174000.exe", mime_type: "application/octet-stream", file_size: 1 }),
    /does not support/
  );
});

test("extraction output limit remains bounded", () => {
  assert.equal(MAX_EXTRACTED_CHARS, 200000);
});
