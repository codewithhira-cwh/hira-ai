import { Router } from "express";
import { createHash } from "node:crypto";
import { getPublicUserFileShare } from "../db/repositories.js";

const router=Router();
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
router.get("/:token",async(req,res)=>{
  const token=req.params.token;
  if(!TOKEN.test(token))return res.status(404).json({error:"This share link is invalid, expired, or revoked."});
  try{
    const tokenHash=createHash("sha256").update(token).digest("hex");
    const share=await getPublicUserFileShare({tokenHash});
    if(!share)return res.status(404).set("Cache-Control","no-store").json({error:"This share link is invalid, expired, or revoked."});
    return res.set({"Cache-Control":"no-store, private","X-Robots-Tag":"noindex, nofollow","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'"}).json({
      ok:true,document:{name:share.original_name,mimeType:share.mime_type,text:share.extracted_text,expiresAt:share.expires_at,readOnly:true}
    });
  }catch(error){
    console.error("[HIRA AI public share]",error.message);
    return res.status(503).set("Cache-Control","no-store").json({error:"Shared document is temporarily unavailable."});
  }
});
export default router;
