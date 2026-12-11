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
async function loadFiles(){
 list.replaceChildren();
 try{
  const data=await fileRequest("/api/files");
  if(!data.files?.length){const empty=document.createElement("p");empty.textContent="No uploaded files yet.";list.append(empty);return;}
  for(const file of data.files){
   const item=document.createElement("article");item.className="file-item";
   const details=document.createElement("div");const name=document.createElement("b");name.textContent=file.original_name;
   const meta=document.createElement("small");meta.textContent=formatSize(Number(file.file_size))+" · "+new Date(file.created_at).toLocaleDateString();details.append(name,meta);
   const remove=document.createElement("button");remove.type="button";remove.className="file-delete";remove.textContent="Delete";
   remove.addEventListener("click",async()=>{
    if(!window.confirm("Permanently delete this uploaded file?"))return;remove.disabled=true;
    try{await fileRequest("/api/files/"+encodeURIComponent(file.id),{method:"DELETE"});message.textContent="File deleted.";await loadFiles();}
    catch(error){message.textContent=error.message||"Could not delete file.";remove.disabled=false;}
   });
   item.append(details,remove);list.append(item);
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
