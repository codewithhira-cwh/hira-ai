import { readFile } from "node:fs/promises";
import path from "node:path";
import pdf from "pdf-parse/lib/pdf-parse.js";
import mammoth from "mammoth";
import { getPrivateFileDirectory } from "./file-storage.js";

export const MAX_EXTRACTED_CHARS = 200_000;
const MAX_PDF_PAGES = 100;
const MIME_EXTENSIONS = Object.freeze({
  "application/pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "text/plain": ".txt"
});

function cleanExtractedText(value) {
  return String(value || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim()
    .slice(0, MAX_EXTRACTED_CHARS);
}

export async function extractDocumentText(file) {
  const extension = MIME_EXTENSIONS[file.mime_type];
  if (!extension) throw new Error("This file type does not support text extraction.");
  if (typeof file.storage_key !== "string" ||
      !/^[0-9a-f-]{36}\.(pdf|docx|txt)$/.test(file.storage_key) || !file.storage_key.endsWith(extension)) {
    throw new Error("Private file reference is invalid.");
  }
  const filePath = path.join(getPrivateFileDirectory(), file.storage_key);
  const bytes = await readFile(filePath);
  if (bytes.length !== Number(file.file_size)) throw new Error("Stored file size does not match its metadata.");

  let text = "";
  if (extension === ".txt") {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } else if (extension === ".pdf") {
    const parsed = await pdf(bytes, { max: MAX_PDF_PAGES });
    if (parsed.numpages > MAX_PDF_PAGES) throw new Error("PDF exceeds the 100-page extraction limit.");
    text = parsed.text;
  } else if (extension === ".docx") {
    const result = await mammoth.extractRawText({ buffer: bytes });
    text = result.value;
  }
  const extractedText = cleanExtractedText(text);
  if (!extractedText) throw new Error("No readable text was found in this document. Scanned-image PDFs need OCR, which is not available yet.");
  return { extractedText, extractedChars: extractedText.length };
}
