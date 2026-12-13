import { Router } from "express";
import { randomUUID, randomBytes, createHash, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
const scrypt=promisify(scryptCallback);
import { createUserFile, addUserFileVersion, listUserFileVersions, restoreUserFileVersion, listUserFiles, browseUserFiles, getUserFile, renameUserFile, deleteUserFiles, listUserFileCollections, listUserFileTags, updateUserFileTags, createUserFileShare, listUserFileShares, revokeUserFileShare, revokeAllUserFileShares, createUserFileCollection, renameUserFileCollection, deleteUserFileCollection, assignUserFileCollection, getUserFileTextPreview, getUserFileVersionTextPreview, updateUserFileVersionAnnotations, setUserFileVersionPinned, getUserFileVersionComparison, deleteUserFile, saveUserFileExtraction, markUserFileExtractionFailed, getExtractedUserFileForChunking, replaceUserFileChunks, getUserFileChunkSummary } from "../db/repositories.js";
import { extractDocumentText } from "../services/document-extractor.js";
import { compareDocumentText } from "../services/document-diff.js";
import { chunkDocumentText } from "../services/document-chunker.js";
import { createLocalEmbeddings, isLocalEmbeddingConfigured } from "../services/local-embeddings.js";
import { requireAuth, requireSameOrigin } from "../middleware/require-auth.js";
import { uploadUserFile, validateStoredUpload, discardUpload, safeOriginalName, removeStoredUpload } from "../services/file-storage.js";
const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
router.use(requireSameOrigin, requireAuth);
router.get("/", async (req,res) => {
  try { const files=await listUserFiles({userId:req.user.id,limit:100}); return res.set("Cache-Control","no-store").json({ok:true,files}); }
  catch(error) { console.error("[HIRA AI files]",error.message); return res.status(503).json({error:"Files are unavailable. Check database setup."}); }
});
router.get("/browse",async(req,res)=>{
  const query=typeof req.query.q==="string"?req.query.q:"";
  const collection=typeof req.query.collection==="string"&&req.query.collection?req.query.collection:"all";
  const tag=typeof req.query.tag==="string"&&req.query.tag?req.query.tag:null;
  const cursor=typeof req.query.cursor==="string"&&req.query.cursor?req.query.cursor:null;
  const rawLimit=req.query.limit===undefined?"50":String(req.query.limit);
  if(query.length>200||!/^[0-9]{1,3}$/.test(rawLimit)||Number(rawLimit)<1||Number(rawLimit)>100)
    return res.status(400).json({error:"Search text or page size is invalid."});
  try{
    const page=await browseUserFiles({userId:req.user.id,query,collection,tag,cursor,limit:Number(rawLimit)});
    return res.set("Cache-Control","no-store").json({ok:true,...page});
  }catch(error){
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI file browse]",error.message);
    return res.status(503).json({error:"File search is unavailable. Apply database migration 011."});
  }
});
router.get("/tags",async(req,res)=>{
  try{return res.set("Cache-Control","no-store").json({ok:true,tags:await listUserFileTags({userId:req.user.id})});}
  catch(error){console.error("[HIRA AI file tags]",error.message);return res.status(503).json({error:"Document tags are unavailable. Apply database migration 015."});}
});
router.patch("/:fileId/tags",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  if(!Array.isArray(req.body?.tags))return res.status(400).json({error:"Tags must be an array."});
  try{
    const file=await updateUserFileTags({userId:req.user.id,fileId:req.params.fileId,tags:req.body.tags});
    if(!file)return res.status(404).json({error:"File not found."});
    return res.set("Cache-Control","no-store").json({ok:true,file});
  }catch(error){
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI file tag update]",error.message);
    return res.status(503).json({error:"Tags could not be saved. Apply database migration 015."});
  }
});
router.post("/", (req,res,next) => uploadUserFile(req,res,error => {
  if (!error) return next();
  if (error.code==="LIMIT_FILE_SIZE") return res.status(413).json({error:"File exceeds the 10 MB limit."});
  if (error.code==="LIMIT_FILE_COUNT" || error.code==="LIMIT_UNEXPECTED_FILE") return res.status(400).json({error:"Upload exactly one file using the file field."});
  if (error.code==="UNSUPPORTED_FILE") return res.status(415).json({error:error.message});
  return res.status(400).json({error:"File upload failed."});
}), async (req,res) => {
  if (!req.file) return res.status(400).json({error:"Choose a file to upload."});
  let stored=false;
  try {
    const meta=await validateStoredUpload(req.file);
    const result=await createUserFile({id:randomUUID(),userId:req.user.id,originalName:safeOriginalName(req.file.originalname),...meta,fileSize:meta.size});
    if(result.duplicate){
      await discardUpload(req.file);stored=true;
      return res.status(409).json({error:"This exact file content already exists in your account.",duplicate:true,existingFileId:result.existingFileId});
    }
    stored=true; return res.status(201).json({ok:true,file:result.file,version:result.version});
  } catch(error) {
    if(!stored) await discardUpload(req.file).catch(()=>{});
    if(/valid PDF|valid DOCX|valid UTF-8|empty or exceeds/i.test(error.message)) return res.status(415).json({error:error.message});
    if(error.code==="USER_FILE_LIMIT") return res.status(409).json({error:error.message});
    console.error("[HIRA AI file upload]",error.message); return res.status(503).json({error:"File could not be saved. Check database and private storage configuration."});
  }
});
router.patch("/:fileId",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  const requestedName=req.body?.originalName;
  if(typeof requestedName!=="string"||!requestedName.trim()||requestedName.length>180)
    return res.status(400).json({error:"Enter a file name up to 180 characters."});
  try {
    const current=await getUserFile({userId:req.user.id,fileId:req.params.fileId});
    if(!current)return res.status(404).json({error:"File not found."});
    const cleaned=safeOriginalName(requestedName);
    const currentExtension=current.original_name.match(/\.[^.]+$/)?.[0]?.toLowerCase()||"";
    const nextExtension=cleaned.match(/\.[^.]+$/)?.[0]?.toLowerCase()||"";
    if(!currentExtension||nextExtension!==currentExtension)
      return res.status(400).json({error:"Keep the original file extension ("+currentExtension+")."});
    const file=await renameUserFile({userId:req.user.id,fileId:req.params.fileId,originalName:cleaned});
    if(!file)return res.status(404).json({error:"File not found."});
    return res.set("Cache-Control","no-store").json({ok:true,file});
  } catch(error) {
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI file rename]",error.message);
    return res.status(503).json({error:"File could not be renamed."});
  }
});
router.get("/:fileId/versions",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  try{
    const file=await getUserFile({userId:req.user.id,fileId:req.params.fileId});
    if(!file)return res.status(404).json({error:"File not found."});
    const versions=await listUserFileVersions({userId:req.user.id,fileId:req.params.fileId});
    return res.set("Cache-Control","no-store").json({ok:true,versions});
  }catch(error){
    console.error("[HIRA AI file versions]",error.message);
    return res.status(503).json({error:"File version history is unavailable. Apply database migration 012."});
  }
});
router.patch("/:fileId/versions/:versionId",async(req,res)=>{
  if(!UUID.test(req.params.fileId)||!UUID.test(req.params.versionId))
    return res.status(400).json({error:"A valid file and version ID are required."});
  const {label=null,notes=null}=req.body||{};
  if((label!==null&&typeof label!=="string")||(notes!==null&&typeof notes!=="string"))
    return res.status(400).json({error:"Label and notes must be text or null."});
  if((label??"").trim().length>80||(notes??"").trim().length>1000)
    return res.status(400).json({error:"Label limit is 80 characters and notes limit is 1,000 characters."});
  try{
    const version=await updateUserFileVersionAnnotations({userId:req.user.id,fileId:req.params.fileId,versionId:req.params.versionId,label,notes});
    if(!version)return res.status(404).json({error:"Document version not found."});
    return res.set("Cache-Control","no-store").json({ok:true,version});
  }catch(error){
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI version annotations]",error.message);
    return res.status(503).json({error:"Version details could not be saved. Apply database migration 013."});
  }
});
router.patch("/:fileId/versions/:versionId/pin",async(req,res)=>{
  if(!UUID.test(req.params.fileId)||!UUID.test(req.params.versionId))
    return res.status(400).json({error:"A valid file and version ID are required."});
  if(typeof req.body?.isPinned!=="boolean")
    return res.status(400).json({error:"isPinned must be true or false."});
  try{
    const version=await setUserFileVersionPinned({userId:req.user.id,fileId:req.params.fileId,versionId:req.params.versionId,isPinned:req.body.isPinned});
    if(!version)return res.status(404).json({error:"Document version not found."});
    return res.set("Cache-Control","no-store").json({ok:true,version});
  }catch(error){
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI version pin]",error.message);
    return res.status(503).json({error:"Version pin state could not be saved. Apply database migration 014."});
  }
});
router.get("/:fileId/versions/compare",async(req,res)=>{
  if(!UUID.test(req.params.fileId)||!UUID.test(req.query.left||"")||!UUID.test(req.query.right||"")||req.query.left===req.query.right)
    return res.status(400).json({error:"Choose two different versions of this file."});
  try{
    const comparison=await getUserFileVersionComparison({
      userId:req.user.id,fileId:req.params.fileId,
      leftVersionId:req.query.left,rightVersionId:req.query.right
    });
    if(!comparison)return res.status(404).json({error:"One or both versions were not found for this file."});
    if(comparison.notExtracted)return res.status(409).json({error:"Extract text from both versions before comparing them."});
    const diff=compareDocumentText(comparison.left.extracted_text,comparison.right.extracted_text);
    return res.set("Cache-Control","no-store").json({
      ok:true,
      left:{id:comparison.left.id,versionNumber:comparison.left.version_number,originalName:comparison.left.original_name,createdAt:comparison.left.created_at},
      right:{id:comparison.right.id,versionNumber:comparison.right.version_number,originalName:comparison.right.original_name,createdAt:comparison.right.created_at},
      diff
    });
  }catch(error){
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI file version comparison]",error.message);
    return res.status(503).json({error:"Document versions could not be compared."});
  }
});
router.get("/:fileId/versions/:versionId/preview",async(req,res)=>{
  if(!UUID.test(req.params.fileId)||!UUID.test(req.params.versionId))
    return res.status(400).json({error:"A valid file and version ID are required."});
  const rawOffset=req.query.offset??"0",rawLimit=req.query.limit??"12000";
  if(!/^\d{1,6}$/.test(rawOffset)||!/^\d{1,5}$/.test(rawLimit))
    return res.status(400).json({error:"Invalid version preview range."});
  const offset=Number(rawOffset),limit=Number(rawLimit);
  if(offset>200000||limit<1||limit>12000)
    return res.status(400).json({error:"Version preview range is outside the allowed limit."});
  try{
    const preview=await getUserFileVersionTextPreview({userId:req.user.id,fileId:req.params.fileId,versionId:req.params.versionId,offset,limit});
    if(!preview)return res.status(404).json({error:"Extracted document version not found."});
    return res.set("Cache-Control","no-store").json({ok:true,preview});
  }catch(error){
    console.error("[HIRA AI version preview]",error.message);
    return res.status(503).json({error:"Document version preview is unavailable."});
  }
});

router.post("/:fileId/versions/:versionId/restore",async(req,res)=>{
  if(!UUID.test(req.params.fileId)||!UUID.test(req.params.versionId))
    return res.status(400).json({error:"A valid file and version ID are required."});
  try{
    const file=await restoreUserFileVersion({userId:req.user.id,fileId:req.params.fileId,versionId:req.params.versionId});
    if(!file)return res.status(404).json({error:"File version not found."});
    const versions=await listUserFileVersions({userId:req.user.id,fileId:req.params.fileId});
    return res.set("Cache-Control","no-store").json({ok:true,file,versions});
  }catch(error){
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI restore file version]",error.message);
    return res.status(503).json({error:"File version could not be restored."});
  }
});
router.post("/:fileId/versions",(req,res,next)=>uploadUserFile(req,res,error=>{
  if(!error)return next();
  if(error.code==="LIMIT_FILE_SIZE")return res.status(413).json({error:"File exceeds the 10 MB per-upload limit."});
  if(error.code==="LIMIT_FILE_COUNT"||error.code==="LIMIT_UNEXPECTED_FILE")return res.status(400).json({error:"Upload exactly one file using the file field."});
  if(error.code==="UNSUPPORTED_FILE")return res.status(415).json({error:error.message});
  return res.status(400).json({error:"Version upload failed."});
}),async(req,res)=>{
  if(!UUID.test(req.params.fileId)) {if(req.file)await discardUpload(req.file).catch(()=>{});return res.status(400).json({error:"A valid file ID is required."});}
  if(!req.file)return res.status(400).json({error:"Choose a replacement file."});
  let stored=false;
  try{
    const current=await getUserFile({userId:req.user.id,fileId:req.params.fileId});
    if(!current){await discardUpload(req.file);stored=true;return res.status(404).json({error:"File not found."});}
    const meta=await validateStoredUpload(req.file);
    const extension=current.original_name.match(/\.[^.]+$/)?.[0]?.toLowerCase()||"";
    const incoming=safeOriginalName(req.file.originalname);
    const incomingExtension=incoming.match(/\.[^.]+$/)?.[0]?.toLowerCase()||"";
    if(!extension||extension!==incomingExtension||current.mime_type!==meta.mimeType){
      await discardUpload(req.file);stored=true;
      return res.status(415).json({error:"A new version must use the same document type and file extension."});
    }
    const result=await addUserFileVersion({userId:req.user.id,fileId:req.params.fileId,originalName:incoming,...meta,fileSize:meta.size});
    if(result.duplicate){
      await discardUpload(req.file);stored=true;
      return res.status(409).json({error:"This exact content already exists in your account history.",duplicate:true,existingFileId:result.existingFileId});
    }
    if(result.notFound){await discardUpload(req.file);stored=true;return res.status(404).json({error:"File not found."});}
    stored=true;
    const versions=await listUserFileVersions({userId:req.user.id,fileId:req.params.fileId});
    return res.status(201).set("Cache-Control","no-store").json({ok:true,file:result.file,version:result.version,versions});
  }catch(error){
    if(!stored)await discardUpload(req.file).catch(()=>{});
    if(/valid PDF|valid DOCX|valid UTF-8|empty or exceeds/i.test(error.message))return res.status(415).json({error:error.message});
    console.error("[HIRA AI file version upload]",error.message);
    return res.status(503).json({error:"New file version could not be saved. Check migration 012 and private storage."});
  }
});
router.post("/:fileId/extract",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  try {
    const file=await getUserFile({userId:req.user.id,fileId:req.params.fileId});
    if(!file)return res.status(404).json({error:"File not found."});
    const extracted=await extractDocumentText(file);
    const saved=await saveUserFileExtraction({userId:req.user.id,fileId:file.id,...extracted});
    if(!saved)return res.status(404).json({error:"File not found."});
    return res.set("Cache-Control","no-store").json({
      ok:true,file:saved,
      preview:extracted.extractedText.slice(0,5000),
      previewTruncated:extracted.extractedText.length>5000
    });
  } catch(error) {
    await markUserFileExtractionFailed({userId:req.user.id,fileId:req.params.fileId}).catch(()=>{});
    const safeMessage=/No readable text|100-page|does not support|invalid|size does not match/i.test(error.message)
      ? error.message : "Document text extraction failed. Check that the file is valid and readable.";
    console.error("[HIRA AI document extraction]",error.message);
    return res.status(422).json({error:safeMessage});
  }
});

router.post("/:fileId/chunk",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  try {
    const file=await getExtractedUserFileForChunking({userId:req.user.id,fileId:req.params.fileId});
    if(!file)return res.status(404).json({error:"Extracted file not found. Extract this file first."});
    const chunks=chunkDocumentText(file.extracted_text);
    let embeddingModel=null;
    if(isLocalEmbeddingConfigured()) {
      try {
        const embedded=await createLocalEmbeddings(chunks.map((chunk)=>chunk.content));
        if(embedded) { embeddingModel=embedded.model; chunks.forEach((chunk,index)=>{chunk.embedding=embedded.vectors[index];chunk.embeddingModel=embedded.model;}); }
      } catch(error) { console.warn("[HIRA AI local embeddings unavailable]",error.message); }
    }
    const result=await replaceUserFileChunks({userId:req.user.id,fileId:file.id,chunks});
    return res.set("Cache-Control","no-store").json({ok:true,fileId:file.id,originalName:file.original_name,...result,embeddingStatus:embeddingModel?"ready":"unavailable",embeddingModel});
  } catch(error) {
    if(error.code==="TOO_MANY_DOCUMENT_CHUNKS")return res.status(413).json({error:error.message});
    if([400,404].includes(error.status))return res.status(error.status).json({error:error.message});
    console.error("[HIRA AI document chunking]",error.message);
    return res.status(503).json({error:"Document chunking failed. Check database migrations 008 and 009."});
  }
});
router.get("/:fileId/chunks",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  try {
    const file=await getUserFile({userId:req.user.id,fileId:req.params.fileId});
    if(!file)return res.status(404).json({error:"File not found."});
    const summary=await getUserFileChunkSummary({userId:req.user.id,fileId:file.id});
    return res.set("Cache-Control","no-store").json({ok:true,fileId:file.id,chunkCount:summary.chunk_count,totalChars:summary.total_chars});
  } catch(error) {
    console.error("[HIRA AI chunk summary]",error.message);
    return res.status(503).json({error:"Chunk status is unavailable. Check database migration 008."});
  }
});

router.get("/:fileId/preview", async (req, res) => {
  if (!UUID.test(req.params.fileId)) return res.status(400).json({ error: "A valid file ID is required." });
  const rawOffset = req.query.offset === undefined ? "0" : String(req.query.offset);
  const rawLimit = req.query.limit === undefined ? "12000" : String(req.query.limit);
  if (!/^\d{1,6}$/.test(rawOffset) || !/^\d{1,5}$/.test(rawLimit)) return res.status(400).json({ error: "Invalid preview range." });
  const offset = Number(rawOffset);
  const limit = Number(rawLimit);
  if (offset > 200000 || limit < 1 || limit > 12000) return res.status(400).json({ error: "Preview range is outside the allowed limit." });
  try {
    const preview = await getUserFileTextPreview({ userId: req.user.id, fileId: req.params.fileId, offset, limit });
    if (!preview) return res.status(404).json({ error: "Extracted document not found." });
    return res.set("Cache-Control", "no-store").json({ ok: true, preview });
  } catch (error) {
    console.error("[HIRA AI file preview]", error.message);
    return res.status(503).json({ error: "Document preview is unavailable." });
  }
});

router.get("/:fileId/shares",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  try{return res.set("Cache-Control","no-store").json({ok:true,shares:await listUserFileShares({userId:req.user.id,fileId:req.params.fileId})});}
  catch(error){console.error("[HIRA AI share list]",error.message);return res.status(503).json({error:"Share links are unavailable. Apply database migrations 016–019."});}
});
router.post("/:fileId/shares",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  const hours=req.body?.expiresInHours===undefined?24:req.body.expiresInHours;
  const password=req.body?.password===undefined?"":req.body.password;
  const accessLevel=req.body?.accessLevel===undefined?"text_view":req.body.accessLevel;
  const showFilename=req.body?.showFilename===undefined?true:req.body.showFilename;
  if(!Number.isInteger(hours)||hours<1||hours>720)return res.status(400).json({error:"Share expiry must be between 1 and 720 hours."});
  if(typeof password!=="string"||password.length>128||(password&&password.length<8))
    return res.status(400).json({error:"Share password must be 8–128 characters, or leave it blank."});
  if(!["text_view","metadata_only"].includes(accessLevel)||typeof showFilename!=="boolean")
    return res.status(400).json({error:"Choose a valid share access level and filename permission."});
  try{
    const token=randomBytes(32).toString("base64url");
    const tokenHash=createHash("sha256").update(token).digest("hex");
    let passwordHash=null;
    if(password){
      const salt=randomBytes(16).toString("base64url");
      const derived=await scrypt(password,salt,64);
      passwordHash="scrypt$"+salt+"$"+Buffer.from(derived).toString("base64url");
    }
    const share=await createUserFileShare({userId:req.user.id,fileId:req.params.fileId,tokenHash,passwordHash,accessLevel,showFilename,expiresAt:new Date(Date.now()+hours*60*60*1000)});
    if(!share)return res.status(409).json({error:"Extract the document text before creating a read-only share link."});
    const configuredBase=(process.env.APP_BASE_URL||"").trim().replace(/\/$/,"");
    const base=configuredBase||`${req.protocol}://${req.get("host")}`;
    return res.status(201).set("Cache-Control","no-store").json({ok:true,share:{...share,password_protected:Boolean(password),url:`${base}/share.html#${token}`}});
  }catch(error){
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI share create]",error.message);
    return res.status(503).json({error:"Share link could not be created. Apply database migrations 016–019."});
  }
});
router.delete("/:fileId/shares",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  try{
    const result=await revokeAllUserFileShares({userId:req.user.id,fileId:req.params.fileId});
    return res.set("Cache-Control","no-store").json({ok:true,...result});
  }catch(error){
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI revoke all shares]",error.message);
    return res.status(503).json({error:"Share links could not be revoked."});
  }
});
router.delete("/:fileId/shares/:shareId",async(req,res)=>{
  if(!UUID.test(req.params.fileId)||!UUID.test(req.params.shareId))return res.status(400).json({error:"A valid file and share ID are required."});
  try{
    const share=await revokeUserFileShare({userId:req.user.id,fileId:req.params.fileId,shareId:req.params.shareId});
    if(!share)return res.status(404).json({error:"Active share link not found."});
    return res.set("Cache-Control","no-store").json({ok:true,revoked:true});
  }catch(error){console.error("[HIRA AI share revoke]",error.message);return res.status(503).json({error:"Share link could not be revoked."});}
});
router.get("/:fileId([0-9a-fA-F-]{36})", async(req,res)=>{
  if(!UUID.test(req.params.fileId)) return res.status(400).json({error:"A valid file ID is required."});
  try { const file=await getUserFile({userId:req.user.id,fileId:req.params.fileId}); if(!file)return res.status(404).json({error:"File not found."}); const {storage_key,...publicFile}=file; return res.set("Cache-Control","no-store").json({ok:true,file:publicFile}); }
  catch(error){console.error("[HIRA AI file metadata]",error.message);return res.status(503).json({error:"File metadata is unavailable."});}
});

router.get("/collections",async(req,res)=>{
  try{return res.set("Cache-Control","no-store").json({ok:true,collections:await listUserFileCollections({userId:req.user.id})});}
  catch(error){console.error("[HIRA AI collections]",error.message);return res.status(503).json({error:"Collections are unavailable. Apply database migration 010."});}
});
router.post("/collections",async(req,res)=>{
  try{const collection=await createUserFileCollection({userId:req.user.id,name:req.body?.name});return res.status(201).set("Cache-Control","no-store").json({ok:true,collection});}
  catch(error){if(error instanceof TypeError)return res.status(400).json({error:error.message});if(error.code==="23505")return res.status(409).json({error:"A collection with that name already exists."});console.error("[HIRA AI collection create]",error.message);return res.status(503).json({error:"Collection could not be created."});}
});
router.patch("/collections/:collectionId",async(req,res)=>{
  if(!UUID.test(req.params.collectionId))return res.status(400).json({error:"A valid collection ID is required."});
  try{const collection=await renameUserFileCollection({userId:req.user.id,collectionId:req.params.collectionId,name:req.body?.name});if(!collection)return res.status(404).json({error:"Collection not found."});return res.set("Cache-Control","no-store").json({ok:true,collection});}
  catch(error){if(error instanceof TypeError)return res.status(400).json({error:error.message});if(error.code==="23505")return res.status(409).json({error:"A collection with that name already exists."});console.error("[HIRA AI collection rename]",error.message);return res.status(503).json({error:"Collection could not be renamed."});}
});
router.delete("/collections/:collectionId",async(req,res)=>{
  if(!UUID.test(req.params.collectionId))return res.status(400).json({error:"A valid collection ID is required."});
  try{const result=await deleteUserFileCollection({userId:req.user.id,collectionId:req.params.collectionId});if(!result)return res.status(404).json({error:"Collection not found."});return res.json({ok:true,deleted:true,filesMovedToUnsorted:true});}
  catch(error){console.error("[HIRA AI collection delete]",error.message);return res.status(503).json({error:"Collection could not be deleted."});}
});
router.patch("/:fileId/collection",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  const collectionId=req.body?.collectionId??null;
  if(collectionId!==null&&(typeof collectionId!=="string"||!UUID.test(collectionId)))return res.status(400).json({error:"A valid collection ID or null is required."});
  try{const file=await assignUserFileCollection({userId:req.user.id,fileId:req.params.fileId,collectionId});if(!file)return res.status(404).json({error:"File or collection not found for this account."});return res.set("Cache-Control","no-store").json({ok:true,file});}
  catch(error){console.error("[HIRA AI collection assignment]",error.message);return res.status(503).json({error:"File could not be moved."});}
});
router.post("/bulk-delete",async(req,res)=>{
  const fileIds=req.body?.fileIds;
  if(!Array.isArray(fileIds)||fileIds.length<1||fileIds.length>25)
    return res.status(400).json({error:"Select between 1 and 25 files."});
  try {
    const deleted=await deleteUserFiles({userId:req.user.id,fileIds});
    const storageKeys=deleted.flatMap(file=>file.storageKeys);
    const results=await Promise.allSettled(storageKeys.map(removeStoredUpload));
    const failedCleanup=results.filter(result=>result.status==="rejected").length;
    return res.set("Cache-Control","no-store").json({ok:true,deletedCount:deleted.length,failedCleanup});
  } catch(error) {
    if(error instanceof TypeError)return res.status(400).json({error:error.message});
    console.error("[HIRA AI bulk file delete]",error.message);
    return res.status(503).json({error:"Selected files could not be deleted."});
  }
});
router.delete("/:fileId",async(req,res)=>{
  if(!UUID.test(req.params.fileId))return res.status(400).json({error:"A valid file ID is required."});
  try { const file=await deleteUserFile({userId:req.user.id,fileId:req.params.fileId});if(!file)return res.status(404).json({error:"File not found."});const cleanup=await Promise.allSettled(file.storageKeys.map(removeStoredUpload));return res.json({ok:true,deleted:true,failedCleanup:cleanup.filter(item=>item.status==="rejected").length}); }
  catch(error){console.error("[HIRA AI file delete]",error.message);return res.status(503).json({error:"File could not be deleted."});}
});
export default router;
