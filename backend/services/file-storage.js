import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import multer from "multer";
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_ACCOUNT = 25;
const TYPES = Object.freeze({ ".pdf":"application/pdf", ".docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".txt":"text/plain" });
export function getPrivateFileDirectory() { return path.resolve(process.env.FILE_STORAGE_DIR || path.join(process.cwd(),"var","private-files")); }
export function safeOriginalName(value) {
  const base=path.basename(String(value||"").replace(/\\/g,"/"));
  const printable=Array.from(base).filter(ch=>{const n=ch.charCodeAt(0);return n>=32&&n!==127;}).join("");
  return printable.replace(/[<>:"|?*]/g,"_").trim().slice(0,180)||"uploaded-file";
}
export function inspectFileBuffer(buffer,extension) {
  if(!Buffer.isBuffer(buffer)||buffer.length<1||buffer.length>MAX_FILE_BYTES)throw new Error("File is empty or exceeds the 10 MB limit.");
  if(extension===".pdf"){
    const header=buffer.length>=12&&buffer.subarray(0,5).toString("ascii")==="%PDF-";
    const eof=buffer.subarray(Math.max(0,buffer.length-2048)).includes(Buffer.from("%%EOF"));
    if(!header||!eof)throw new Error("The file is not a valid PDF document.");
    return {mime:TYPES[extension]};
  }
  if(extension===".docx"){
    const zip=buffer.length>4&&buffer[0]===0x50&&buffer[1]===0x4b&&[0x03,0x05,0x07].includes(buffer[2])&&[0x04,0x06,0x08].includes(buffer[3]);
    if(!zip||!buffer.includes(Buffer.from("[Content_Types].xml"))||!buffer.includes(Buffer.from("word/document.xml")))throw new Error("The file is not a valid DOCX document.");
    return {mime:TYPES[extension]};
  }
  if(extension===".txt"){
    let decoded;
    try{decoded=new TextDecoder("utf-8",{fatal:true}).decode(buffer);}catch{throw new Error("The file must contain valid UTF-8 plain text.");}
    const invalid=Array.from(decoded).some(ch=>{const n=ch.charCodeAt(0);return(n<32&&![9,10,13].includes(n))||n===127;});
    if(invalid)throw new Error("Text file contains unsupported control characters.");
    return {mime:TYPES[extension]};
  }
  throw new Error("Only PDF, DOCX, and TXT files are supported.");
}
async function ensurePrivateDirectory(){const dir=getPrivateFileDirectory();await mkdir(dir,{recursive:true,mode:0o700});await chmod(dir,0o700);return dir;}
const disk=multer.diskStorage({
  destination:async(_req,_file,cb)=>{try{cb(null,await ensurePrivateDirectory());}catch(error){cb(error);}},
  filename:(_req,file,cb)=>cb(null,randomUUID()+path.extname(file.originalname||"").toLowerCase())
});
export const uploadUserFile=multer({
  storage:disk,limits:{fileSize:MAX_FILE_BYTES,files:1,fields:0,parts:1},
  fileFilter:(_req,file,cb)=>{const ext=path.extname(file.originalname||"").toLowerCase();if(!TYPES[ext]||file.mimetype!==TYPES[ext]){const error=new Error("Choose a PDF, DOCX, or TXT file with a matching file type.");error.code="UNSUPPORTED_FILE";return cb(error);}cb(null,true);}
}).single("file");
export async function validateStoredUpload(file){
  await chmod(file.path,0o600);
  const ext=path.extname(file.filename).toLowerCase();const bytes=await readFile(file.path);const type=inspectFileBuffer(bytes,ext);
  return{storageKey:file.filename,mimeType:type.mime,size:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")};
}
export async function removeStoredUpload(storageKey){
  if(typeof storageKey!=="string"||!/^[0-9a-f-]{36}[.](pdf|docx|txt)$/.test(storageKey))return;
  try{await unlink(path.join(getPrivateFileDirectory(),storageKey));}catch(error){if(error.code!=="ENOENT")throw error;}
}
export async function discardUpload(file){if(file?.filename)await removeStoredUpload(file.filename);}
