import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import multer from "multer";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_ACCOUNT = 25;
const TYPES = Object.freeze({
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain"
});
export function getPrivateFileDirectory() {
  return path.resolve(process.env.FILE_STORAGE_DIR || path.join(process.cwd(), "var", "private-files"));
}
export function safeOriginalName(value) {
  const base = path.basename(String(value || "").replace(/\\/g, "/"));
  return base.replace(/[\\u0000-\\u001f\\u007f]/g, "").replace(/[<>:"|?*]/g, "_").trim().slice(0, 180) || "uploaded-file";
}
export function inspectFileBuffer(buffer, extension) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 1 || buffer.length > MAX_FILE_BYTES) throw new Error("File is empty or exceeds the 10 MB limit.");
  if (extension === ".pdf") {
    if (buffer.length < 12 || buffer.subarray(0, 5).toString("ascii") !== "%PDF-" || !buffer.subarray(Math.max(0, buffer.length - 2048)).includes(Buffer.from("%%EOF"))) throw new Error("The file is not a valid PDF document.");
    return { mime: TYPES[extension] };
  }
  if (extension === ".docx") {
    const zip = buffer.length > 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && [0x03,0x05,0x07].includes(buffer[2]) && [0x04,0x06,0x08].includes(buffer[3]);
    if (!zip || !buffer.includes(Buffer.from("[Content_Types].xml")) || !buffer.includes(Buffer.from("word/document.xml"))) throw new Error("The file is not a valid DOCX document.");
    return { mime: TYPES[extension] };
  }
  if (extension === ".txt") {
    try {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      if (decoded.includes("\\0") || /[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F]/.test(decoded)) throw new Error("control");
    } catch { throw new Error("The file must contain valid UTF-8 plain text without unsupported control characters."); }
    return { mime: TYPES[extension] };
  }
  throw new Error("Only PDF, DOCX, and TXT files are supported.");
}
async function ensurePrivateDirectory() {
  const directory = getPrivateFileDirectory();
  await mkdir(directory, { recursive: true, mode: 0o700 });
  return directory;
}
const disk = multer.diskStorage({
  destination: async (_req, _file, callback) => { try { callback(null, await ensurePrivateDirectory()); } catch (error) { callback(error); } },
  filename: (_req, file, callback) => callback(null, `${randomUUID()}${path.extname(file.originalname || "").toLowerCase()}`)
});
export const uploadUserFile = multer({
  storage: disk, limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 0, parts: 1 },
  fileFilter: (_req, file, callback) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!TYPES[ext] || file.mimetype !== TYPES[ext]) {
      const error = new Error("Choose a PDF, DOCX, or TXT file with a matching file type.");
      error.code = "UNSUPPORTED_FILE"; return callback(error);
    }
    callback(null, true);
  }
}).single("file");
export async function validateStoredUpload(file) {
  const extension = path.extname(file.filename).toLowerCase();
  const bytes = await readFile(file.path);
  const type = inspectFileBuffer(bytes, extension);
  return { storageKey: file.filename, mimeType: type.mime, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
export async function removeStoredUpload(storageKey) {
  if (typeof storageKey !== "string" || !/^[0-9a-f-]{36}\\.(pdf|docx|txt)$/.test(storageKey)) return;
  try { await unlink(path.join(getPrivateFileDirectory(), storageKey)); } catch (error) { if (error.code !== "ENOENT") throw error; }
}
export async function discardUpload(file) { if (file?.filename) await removeStoredUpload(file.filename); }
