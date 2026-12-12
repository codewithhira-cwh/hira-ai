import { Router } from "express";
import { createHash, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getPublicUserFileShare, recordPublicUserFileShareAccess } from "../db/repositories.js";

const router=Router();
const scrypt=promisify(scryptCallback);
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
const attempts=new Map();
const WINDOW_MS=15*60*1000;
const MAX_ATTEMPTS=5;
function allowAttempt(key){
  const now=Date.now();
  for(const [entry,value] of attempts){if(value.resetAt<=now)attempts.delete(entry);}
  if(attempts.size>5000){const oldest=attempts.keys().next().value;if(oldest)attempts.delete(oldest);}
  const current=attempts.get(key);
  if(!current||current.resetAt<=now){attempts.set(key,{count:1,resetAt:now+WINDOW_MS});return true;}
  if(current.count>=MAX_ATTEMPTS)return false;
  current.count+=1;return true;
}
function publicHeaders(res){
  return res.set({"Cache-Control":"no-store, private","X-Robots-Tag":"noindex, nofollow","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'","Referrer-Policy":"no-referrer"});
}
function documentPayload(share){
  const document={expiresAt:share.expires_at,readOnly:true,accessLevel:share.access_level};
  if(share.show_filename)document.name=share.original_name;
  if(share.access_level==="text_view"){
    document.mimeType=share.mime_type;
    document.text=share.extracted_text;
  }
  return {ok:true,document};
}
async function recordAccess(token){
  if(!TOKEN.test(token||""))return null;
  const tokenHash=createHash("sha256").update(token).digest("hex");
  return recordPublicUserFileShareAccess({tokenHash});
}
async function findShare(token){
  if(!TOKEN.test(token||""))return null;
  const tokenHash=createHash("sha256").update(token).digest("hex");
  return getPublicUserFileShare({tokenHash});
}
router.get("/:token",async(req,res)=>{
  try{
    const share=await findShare(req.params.token);
    if(!share)return publicHeaders(res).status(404).json({error:"This share link is invalid, expired, or revoked."});
    if(share.password_hash)return publicHeaders(res).json({ok:true,passwordRequired:true,accessLevel:share.access_level});
    const access=await recordAccess(req.params.token);
    if(!access)return publicHeaders(res).status(404).json({error:"This share link is invalid, expired, or revoked."});
    return publicHeaders(res).json(documentPayload(share));
  }catch(error){
    console.error("[HIRA AI public share]",error.message);
    return publicHeaders(res).status(503).json({error:"Shared document is temporarily unavailable."});
  }
});
router.post("/:token/unlock",async(req,res)=>{
  const token=req.params.token;
  const password=req.body?.password;
  if(!TOKEN.test(token||"")||typeof password!=="string"||password.length<1||password.length>128)
    return publicHeaders(res).status(400).json({error:"Enter a valid share password."});
  const ip=String(req.ip||req.socket?.remoteAddress||"unknown").slice(0,100);
  const tokenKey=createHash("sha256").update(token).digest("hex").slice(0,20);
  const attemptKey=ip+":"+tokenKey;
  if(!allowAttempt(attemptKey))return publicHeaders(res).set("Retry-After","900").status(429).json({error:"Too many password attempts. Try again later."});
  try{
    const share=await findShare(token);
    if(!share||!share.password_hash)return publicHeaders(res).status(404).json({error:"This share link is invalid, expired, or revoked."});
    const parts=share.password_hash.split("$");
    if(parts.length!==3||parts[0]!=="scrypt")return publicHeaders(res).status(503).json({error:"This share link cannot be unlocked."});
    const expected=Buffer.from(parts[2],"base64url");
    const actual=Buffer.from(await scrypt(password,parts[1],expected.length));
    if(expected.length!==actual.length||!timingSafeEqual(expected,actual))
      return publicHeaders(res).status(401).json({error:"Incorrect share password."});
    const access=await recordAccess(token);
    if(!access)return publicHeaders(res).status(404).json({error:"This share link is invalid, expired, or revoked."});
    attempts.delete(attemptKey);
    return publicHeaders(res).json(documentPayload(share));
  }catch(error){
    console.error("[HIRA AI share unlock]",error.message);
    return publicHeaders(res).status(503).json({error:"Shared document is temporarily unavailable."});
  }
});
export default router;
