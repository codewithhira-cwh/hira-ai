const form=document.querySelector("#file-upload-form");
const input=document.querySelector("#account-file-input");
const button=document.querySelector("#file-upload-button");
const list=document.querySelector("#file-list");
const message=document.querySelector("#file-manager-message");
async function fileRequest(url,options={}){
 const response=await fetch(url,{credentials:"same-origin",...options});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||"File request failed.");
 return data;
}
function formatSize(bytes){if(bytes<1024)return bytes+" B";if(bytes<1048576)return(bytes/1024).toFixed(1)+" KB";return(bytes/1048576).toFixed(1)+" MB";}
function addChunkButton(file,actions){
 const chunkButton=document.createElement("button");chunkButton.type="button";chunkButton.className="file-extract";chunkButton.textContent="Build chunks";
 chunkButton.addEventListener("click",async()=>{
  chunkButton.disabled=true;chunkButton.textContent="Chunking…";message.textContent="Splitting extracted text into private searchable sections…";
  try{
   const result=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/chunk",{method:"POST"});
   message.textContent="Document prepared: "+result.chunkCount+" chunks, "+result.totalChars.toLocaleString()+" characters. Document chunks are ready for chat retrieval.";
   chunkButton.textContent="Rebuild chunks";
  }catch(error){message.textContent=error.message||"Document chunking failed.";chunkButton.textContent="Retry chunking";}
  finally{chunkButton.disabled=false;}
 });
 actions.insertBefore(chunkButton,actions.lastElementChild);
 return chunkButton;
}
async function loadFiles(){
 list.replaceChildren();
 try{
  const data=await fileRequest("/api/files");
  if(!data.files?.length){const empty=document.createElement("p");empty.textContent="No uploaded files yet.";list.append(empty);return;}
  for(const file of data.files){
   const item=document.createElement("article");item.className="file-item";
   const details=document.createElement("div");const name=document.createElement("b");name.textContent=file.original_name;
   const meta=document.createElement("small");meta.textContent=formatSize(Number(file.file_size))+" · "+new Date(file.created_at).toLocaleDateString();details.append(name,meta);
   const actions=document.createElement("div");actions.className="file-actions";
   const extract=document.createElement("button");extract.type="button";extract.className="file-extract";extract.textContent=file.extraction_status==="completed"?"Re-extract text":"Extract text";
   const renameFileButton=document.createElement("button");renameFileButton.type="button";renameFileButton.className="file-rename";renameFileButton.textContent="Rename";
   const remove=document.createElement("button");remove.type="button";remove.className="file-delete";remove.textContent="Delete";
   renameFileButton.addEventListener("click",async()=>{
    const currentName=file.original_name;
    const nextName=window.prompt("Rename document (keep "+(currentName.match(/\\.[^.]+$/)?.[0]||"the file extension")+"):",currentName);
    if(nextName===null||!nextName.trim()||nextName.trim()===currentName)return;
    renameFileButton.disabled=true;renameFileButton.textContent="Saving…";
    try{await fileRequest("/api/files/"+encodeURIComponent(file.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({originalName:nextName.trim()})});message.textContent="File renamed.";await loadFiles();}
    catch(error){message.textContent=error.message||"Could not rename file.";renameFileButton.disabled=false;renameFileButton.textContent="Rename";}
   });
   let chunkButton=null;
   if(file.extraction_status==="completed")chunkButton=addChunkButton(file,actions);
   remove.addEventListener("click",async()=>{
    if(!window.confirm("Permanently delete this uploaded file?"))return;remove.disabled=true;
    try{await fileRequest("/api/files/"+encodeURIComponent(file.id),{method:"DELETE"});message.textContent="File deleted.";await loadFiles();}
    catch(error){message.textContent=error.message||"Could not delete file.";remove.disabled=false;}
   });
   extract.addEventListener("click",async()=>{
    extract.disabled=true;extract.textContent="Extracting…";message.textContent="Reading document text…";
    try{
     const result=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/extract",{method:"POST"});
     message.textContent="Text extracted: "+result.file.extracted_chars.toLocaleString()+" characters. You can now attach this document to a chat.";
     const preview=document.createElement("pre");preview.className="file-preview";preview.textContent=result.preview+(result.previewTruncated?"\n\n[Preview shortened. Full text is stored privately.]":"");
     const old=item.querySelector(".file-preview");if(old)old.remove();item.append(preview);
     extract.textContent="Re-extract text";
     if(!chunkButton)chunkButton=addChunkButton(file,actions);
    }catch(error){message.textContent=error.message||"Text extraction failed.";extract.textContent="Retry extraction";}
    finally{extract.disabled=false;}
   });
   actions.append(extract);if(chunkButton)actions.append(chunkButton);actions.append(renameFileButton,remove);item.append(details,actions);list.append(item);
  }
 }catch(error){const note=document.createElement("p");note.textContent=error.message||"File storage is unavailable until database and private storage are configured.";list.append(note);}
}
form?.addEventListener("submit",async event=>{
 event.preventDefault();if(!input.files?.length||!form.reportValidity())return;
 button.disabled=true;message.textContent="Uploading securely…";
 try{const body=new FormData();body.append("file",input.files[0]);await fileRequest("/api/files",{method:"POST",body});input.value="";message.textContent="File uploaded to your private account storage.";await loadFiles();}
 catch(error){message.textContent=error.message||"Upload failed.";}
 finally{button.disabled=false;}
});
document.addEventListener("hira-auth-changed",event=>{
 if(event.detail?.user)loadFiles();
 else{list.replaceChildren();const note=document.createElement("p");note.textContent="Sign in to manage your files.";list.append(note);message.textContent="";input.value="";}
});
