const form=document.querySelector("#file-upload-form");
const input=document.querySelector("#account-file-input");
const button=document.querySelector("#file-upload-button");
const list=document.querySelector("#file-list");
const message=document.querySelector("#file-manager-message");
const collectionForm=document.querySelector("#collection-create-form");
const collectionNameInput=document.querySelector("#collection-name");
const collectionList=document.querySelector("#collection-list");
const fileSearch=document.querySelector("#file-search");
const collectionFilter=document.querySelector("#file-collection-filter");
const tagFilter=document.querySelector("#file-tag-filter");
let allFiles=[];
let collections=[];
let nextFileCursor=null;
let filePageLoading=false;
let pendingFileReload=false;
const selectedFileIds=new Set();
async function fileRequest(url,options={}){
 const response=await fetch(url,{credentials:"same-origin",...options});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||"File request failed.");
 return data;
}
async function loadCollections(){
 const data=await fileRequest("/api/files/collections");collections=data.collections||[];
 if(collectionFilter){const selected=collectionFilter.value;collectionFilter.replaceChildren();const all=document.createElement("option");all.value="";all.textContent="All collections";collectionFilter.append(all);const unsortedOption=document.createElement("option");unsortedOption.value="__unsorted__";unsortedOption.textContent="Unsorted";collectionFilter.append(unsortedOption);for(const collection of collections){const option=document.createElement("option");option.value=collection.id;option.textContent=collection.name;collectionFilter.append(option);}collectionFilter.value=[...collectionFilter.options].some(option=>option.value===selected)?selected:"";}
 collectionList?.replaceChildren();
 for(const collection of collections){
  const item=document.createElement("div");item.className="collection-item";
  const name=document.createElement("span");name.textContent=collection.name+" · "+collection.file_count+" files";
  const rename=document.createElement("button");rename.type="button";rename.textContent="Rename";rename.className="collection-rename";
  rename.addEventListener("click",async()=>{
   const nextName=window.prompt("Rename collection:",collection.name);
   if(nextName===null||!nextName.trim()||nextName.trim()===collection.name)return;
   rename.disabled=true;
   try{await fileRequest("/api/files/collections/"+encodeURIComponent(collection.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:nextName.trim()})});message.textContent="Collection renamed.";await loadFiles();}
   catch(error){message.textContent=error.message||"Collection could not be renamed.";rename.disabled=false;}
  });
  const remove=document.createElement("button");remove.type="button";remove.textContent="Delete";remove.className="collection-delete";
  remove.addEventListener("click",async()=>{
   if(!window.confirm("Delete collection "+collection.name+"? Files will remain in your account as unfiled."))return;
   remove.disabled=true;
   try{await fileRequest("/api/files/collections/"+encodeURIComponent(collection.id),{method:"DELETE"});message.textContent="Collection deleted. Its files remain safe in My Files.";await loadFiles();}
   catch(error){message.textContent=error.message||"Collection could not be deleted.";remove.disabled=false;}
  });
  item.append(name,rename,remove);collectionList?.append(item);
 }
}
async function loadTagOptions(){
 const data=await fileRequest("/api/files/tags");const tags=data.tags||[];
 if(!tagFilter)return;
 const selected=tagFilter.value;tagFilter.replaceChildren();
 const all=document.createElement("option");all.value="";all.textContent="All tags";tagFilter.append(all);
 for(const tag of tags){const option=document.createElement("option");option.value=tag;option.textContent=tag;tagFilter.append(option);}
 tagFilter.value=tags.includes(selected)?selected:"";
}
collectionForm?.addEventListener("submit",async event=>{
 event.preventDefault();if(!collectionNameInput?.value.trim()||!collectionForm.reportValidity())return;
 const submit=collectionForm.querySelector('button[type="submit"]');submit.disabled=true;
 try{await fileRequest("/api/files/collections",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:collectionNameInput.value.trim()})});collectionNameInput.value="";message.textContent="Collection created.";await loadFiles();}
 catch(error){message.textContent=error.message||"Collection could not be created.";}
 finally{submit.disabled=false;}
});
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
async function loadFiles({append=false}={}){
 if(filePageLoading){if(!append)pendingFileReload=true;return;}
 filePageLoading=true;
 if(!append){nextFileCursor=null;allFiles=[];list.replaceChildren();selectedFileIds.clear();}
 try{
  const params=new URLSearchParams({q:(fileSearch?.value||"").trim(),collection:collectionFilter?.value||"all",tag:tagFilter?.value||"",limit:"50"});
  if(append&&nextFileCursor)params.set("cursor",nextFileCursor);
  const [data]=await Promise.all([fileRequest("/api/files/browse?"+params.toString()),loadCollections(),loadTagOptions()]);
  allFiles=append?[...allFiles,...(data.files||[])]:data.files||[];
  nextFileCursor=data.nextCursor||null;
  renderFiles();
 }catch(error){
  if(!append)allFiles=[];
  const note=document.createElement("p");note.textContent=error.message||"File storage is unavailable until database and private storage are configured.";list.replaceChildren(note);
 }finally{
  filePageLoading=false;
  if(pendingFileReload){pendingFileReload=false;loadFiles();}
 }
}
function renderFiles(){
 list.replaceChildren();selectedFileIds.clear();
 const visibleFiles=allFiles;
 if(!visibleFiles.length){const empty=document.createElement("p");empty.textContent="No files match this search or collection.";list.append(empty);return;}
  const toolbar=document.createElement("div");toolbar.className="file-bulk-toolbar";
  const selectAllLabel=document.createElement("label");selectAllLabel.className="file-select-all";
  const selectAll=document.createElement("input");selectAll.type="checkbox";selectAll.setAttribute("aria-label","Select all files");
  const selectText=document.createElement("span");selectText.textContent="Select all";selectAllLabel.append(selectAll,selectText);
  const count=document.createElement("span");count.className="file-selection-count";count.textContent="0 selected";
  const bulkDelete=document.createElement("button");bulkDelete.type="button";bulkDelete.className="file-bulk-delete";bulkDelete.textContent="Delete selected";bulkDelete.disabled=true;
  const updateSelection=()=>{count.textContent=selectedFileIds.size+" selected";bulkDelete.disabled=selectedFileIds.size===0;selectAll.checked=selectedFileIds.size===visibleFiles.length;selectAll.indeterminate=selectedFileIds.size>0&&selectedFileIds.size<visibleFiles.length;};
  selectAll.addEventListener("change",()=>{for(const file of visibleFiles){if(selectAll.checked)selectedFileIds.add(file.id);else selectedFileIds.delete(file.id);}list.querySelectorAll(".file-select-checkbox").forEach(box=>box.checked=selectAll.checked);updateSelection();});
  bulkDelete.addEventListener("click",async()=>{
   const ids=[...selectedFileIds];if(!ids.length||!window.confirm("Permanently delete "+ids.length+" selected file(s)? Their searchable chunks will also be removed."))return;
   bulkDelete.disabled=true;bulkDelete.textContent="Deleting…";
   try{
    let deletedCount=0,failedCleanup=0;
    for(let index=0;index<ids.length;index+=25){
     const result=await fileRequest("/api/files/bulk-delete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({fileIds:ids.slice(index,index+25)})});
     deletedCount+=result.deletedCount||0;failedCleanup+=result.failedCleanup||0;
    }
    message.textContent=deletedCount+" file(s) deleted."+(failedCleanup?" "+failedCleanup+" storage cleanup(s) need attention.":"");await loadFiles();
   }
   catch(error){message.textContent=error.message||"Bulk delete failed.";bulkDelete.disabled=false;bulkDelete.textContent="Delete selected";}
  });
  toolbar.append(selectAllLabel,count,bulkDelete);list.append(toolbar);
  for(const file of visibleFiles){
   const item=document.createElement("article");item.className="file-item";
   const selectBox=document.createElement("input");selectBox.type="checkbox";selectBox.className="file-select-checkbox";selectBox.setAttribute("aria-label","Select "+file.original_name);
   selectBox.addEventListener("change",()=>{if(selectBox.checked)selectedFileIds.add(file.id);else selectedFileIds.delete(file.id);updateSelection();});
   const details=document.createElement("div");const name=document.createElement("b");name.textContent=file.original_name;
   const meta=document.createElement("small");meta.textContent=formatSize(Number(file.file_size))+" · "+new Date(file.created_at).toLocaleDateString();details.append(name,meta);
   const tagDisplay=document.createElement("div");tagDisplay.className="file-tag-list";
   for(const tag of (file.tags||[])){const chip=document.createElement("span");chip.className="file-tag-chip";chip.textContent=tag;tagDisplay.append(chip);}
   if((file.tags||[]).length)details.append(tagDisplay);

   const actions=document.createElement("div");actions.className="file-actions";
   const collectionSelect=document.createElement("select");collectionSelect.className="file-collection-select";collectionSelect.setAttribute("aria-label","Collection for "+file.original_name);
   const unsorted=document.createElement("option");unsorted.value="";unsorted.textContent="Unsorted";collectionSelect.append(unsorted);
   for(const collection of collections){const option=document.createElement("option");option.value=collection.id;option.textContent=collection.name;collectionSelect.append(option);}
   collectionSelect.value=file.collection_id||"";
   collectionSelect.addEventListener("change",async()=>{collectionSelect.disabled=true;try{await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/collection",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({collectionId:collectionSelect.value||null})});message.textContent="File moved to "+(collectionSelect.selectedOptions[0]?.textContent||"Unsorted")+".";}catch(error){message.textContent=error.message||"File could not be moved.";collectionSelect.value=file.collection_id||"";}finally{collectionSelect.disabled=false;}});

   const extract=document.createElement("button");extract.type="button";extract.className="file-extract";extract.textContent=file.extraction_status==="completed"?"Re-extract text":"Extract text";
   const renameFileButton=document.createElement("button");renameFileButton.type="button";renameFileButton.className="file-rename";renameFileButton.textContent="Rename";
   const editTagsButton=document.createElement("button");editTagsButton.type="button";editTagsButton.className="file-edit-tags";editTagsButton.textContent="Edit tags";
   editTagsButton.addEventListener("click",async()=>{
    const current=(file.tags||[]).join(", ");
    const raw=window.prompt("Document tags, comma-separated (up to 30; each up to 32 characters):",current);
    if(raw===null)return;
    const tags=raw.split(",").map(tag=>tag.trim().toLowerCase()).filter(Boolean);
    editTagsButton.disabled=true;editTagsButton.textContent="Saving…";
    try{
     await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/tags",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({tags})});
     message.textContent="Document tags saved.";await loadFiles();
    }catch(error){message.textContent=error.message||"Document tags could not be saved.";}
    finally{editTagsButton.disabled=false;editTagsButton.textContent="Edit tags";}
   });

   const remove=document.createElement("button");remove.type="button";remove.className="file-delete";remove.textContent="Delete";
   const versionsButton=document.createElement("button");versionsButton.type="button";versionsButton.className="file-versions";versionsButton.textContent="Versions";
   const newVersionButton=document.createElement("button");newVersionButton.type="button";newVersionButton.className="file-new-version";newVersionButton.textContent="Upload new version";
   const shareButton=document.createElement("button");shareButton.type="button";shareButton.className="file-share";shareButton.textContent=file.extraction_status==="completed"?"Create share link":"Extract text to share";shareButton.disabled=file.extraction_status!=="completed";shareButton.title="Creates a read-only link to extracted document text, not the original file.";
   shareButton.addEventListener("click",async()=>{
    const raw=window.prompt("Share link expiry in hours (1–720):","24");if(raw===null)return;
    const hours=Number(raw);if(!Number.isInteger(hours)||hours<1||hours>720){message.textContent="Choose an expiry between 1 and 720 hours.";return;}
    const accessChoice=window.prompt("Access level: type TEXT for extracted-text viewing, or META for metadata-only access.","TEXT");if(accessChoice===null)return;
    const accessLevel=accessChoice.trim().toLowerCase()==="text"?"text_view":accessChoice.trim().toLowerCase()==="meta"?"metadata_only":null;
    if(!accessLevel){message.textContent="Choose TEXT or META for the share access level.";return;}
    const showFilename=window.confirm("Allow the recipient to see the original filename? Choose Cancel to hide it.");
    const password=window.prompt("Optional share password (8–128 characters). Leave blank for link-only access:","");if(password===null)return;
    if(password&&(password.length<8||password.length>128)){message.textContent="Share password must be 8–128 characters.";return;}
    shareButton.disabled=true;shareButton.textContent="Creating…";
    try{
     const data=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/shares",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({expiresInHours:hours,password,accessLevel,showFilename})});
     const url=data.share.url;
     try{await navigator.clipboard.writeText(url);message.textContent="Read-only "+(data.share.password_protected?"password-protected ":"")+"share link created and copied. Expires "+new Date(data.share.expires_at).toLocaleString()+".";}
     catch{window.prompt("Copy this read-only share link:",url);message.textContent="Share link created. Keep it private; recipient access follows the permissions you selected.";}
    }catch(error){message.textContent=error.message||"Share link could not be created.";}
    finally{shareButton.disabled=false;shareButton.textContent="Create share link";}
   });
   const manageSharesButton=document.createElement("button");manageSharesButton.type="button";manageSharesButton.className="file-manage-shares";manageSharesButton.textContent="Manage links";
   manageSharesButton.addEventListener("click",async()=>{
    manageSharesButton.disabled=true;manageSharesButton.textContent="Loading…";
    try{
     const data=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/shares");
     const old=item.querySelector(".file-share-list");if(old)old.remove();
     const panel=document.createElement("div");panel.className="file-share-list";
     const activeShares=(data.shares||[]).filter(share=>share.active);
     if(activeShares.length){
      const revokeAll=document.createElement("button");revokeAll.type="button";revokeAll.className="file-share-revoke-all";revokeAll.textContent="Revoke all active links ("+activeShares.length+")";
      revokeAll.addEventListener("click",async()=>{
       if(!window.confirm("Revoke all "+activeShares.length+" active share link(s) for this document? Recipients will lose access immediately."))return;
       revokeAll.disabled=true;revokeAll.textContent="Revoking…";
       try{
        const result=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/shares",{method:"DELETE"});
        message.textContent=(result.revokedCount||0)+" active share link(s) revoked.";
        manageSharesButton.click();
       }catch(error){message.textContent=error.message||"Active share links could not be revoked.";revokeAll.disabled=false;revokeAll.textContent="Revoke all active links";}
      });
      panel.append(revokeAll);
     }
     for(const share of (data.shares||[])){
      const row=document.createElement("div");row.className="file-share-row";
      const lastAccess=share.last_accessed_at?new Date(share.last_accessed_at).toLocaleString():"Never opened";
      const info=document.createElement("small");info.textContent=(share.active?"Active":"Expired / revoked")+(share.password_protected?" · Password protected":" · Link access")+(share.access_level==="metadata_only"?" · Metadata only":" · Text view")+(share.show_filename?" · Filename visible":" · Filename hidden")+" · Opens "+Number(share.view_count||0)+" · Last opened "+lastAccess+" · Expires "+new Date(share.expires_at).toLocaleString();
      row.append(info);
      if(share.active){
       const revoke=document.createElement("button");revoke.type="button";revoke.textContent="Revoke";revoke.className="file-share-revoke";
       revoke.addEventListener("click",async()=>{revoke.disabled=true;try{await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/shares/"+encodeURIComponent(share.id),{method:"DELETE"});info.textContent="Revoked";revoke.remove();message.textContent="Share link revoked.";}catch(error){message.textContent=error.message||"Could not revoke link.";revoke.disabled=false;}});
       row.append(revoke);
      }
      panel.append(row);
     }
     if(!(data.shares||[]).length){const empty=document.createElement("small");empty.textContent="No share links created.";panel.append(empty);}
     item.append(panel);
    }catch(error){message.textContent=error.message||"Share links could not be loaded.";}
    finally{manageSharesButton.disabled=false;manageSharesButton.textContent="Manage links";}
   });

   versionsButton.addEventListener("click",async()=>{
    versionsButton.disabled=true;versionsButton.textContent="Loading…";
    try{
     const data=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/versions");
     const old=item.querySelector(".file-version-list");if(old)old.remove();
     const panel=document.createElement("div");panel.className="file-version-list";
     const versions=data.versions||[];
     const currentVersion=versions.find(version=>version.is_current);
     for(const version of versions){
      const row=document.createElement("div");row.className="file-version-row";
      const label=document.createElement("span");label.textContent="v"+version.version_number+" · "+version.original_name+(version.is_current?" · Current":"");
      const info=document.createElement("small");info.textContent=formatSize(Number(version.file_size))+" · "+new Date(version.created_at).toLocaleString();
      if(version.label)label.textContent="v"+version.version_number+" · "+version.label+(version.is_current?" · Current":"");
      row.append(label,info);
      if(version.notes){const note=document.createElement("small");note.className="file-version-note";note.textContent=version.notes;row.append(note);}
      const annotate=document.createElement("button");annotate.type="button";annotate.className="file-version-annotate";annotate.textContent="Edit label / notes";
      annotate.addEventListener("click",async()=>{
       const nextLabel=window.prompt("Version label (up to 80 characters):",version.label||"");
       if(nextLabel===null)return;
       const nextNotes=window.prompt("Version notes (up to 1,000 characters):",version.notes||"");
       if(nextNotes===null)return;
       annotate.disabled=true;annotate.textContent="Saving…";
       try{
        const saved=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/versions/"+encodeURIComponent(version.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({label:nextLabel,notes:nextNotes})});
        version.label=saved.version.label;version.notes=saved.version.notes;
        label.textContent="v"+version.version_number+" · "+(version.label||version.original_name)+(version.is_current?" · Current":"");
        let note=row.querySelector(".file-version-note");
        if(version.notes){if(!note){note=document.createElement("small");note.className="file-version-note";row.append(note);}note.textContent=version.notes;}
        else if(note)note.remove();
        message.textContent="Version details saved.";
       }catch(error){message.textContent=error.message||"Version details could not be saved.";}
       finally{annotate.disabled=false;annotate.textContent="Edit label / notes";}
      });
      row.append(annotate);
      const pinButton=document.createElement("button");pinButton.type="button";pinButton.className="file-version-pin";pinButton.textContent=version.is_pinned?"★ Pinned":"☆ Pin";
      pinButton.setAttribute("aria-pressed",String(Boolean(version.is_pinned)));
      pinButton.addEventListener("click",async()=>{
       const nextPinned=!version.is_pinned;pinButton.disabled=true;pinButton.textContent=nextPinned?"Pinning…":"Unpinning…";
       try{
        const saved=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/versions/"+encodeURIComponent(version.id)+"/pin",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({isPinned:nextPinned})});
        version.is_pinned=saved.version.is_pinned;
        pinButton.textContent=version.is_pinned?"★ Pinned":"☆ Pin";
        pinButton.setAttribute("aria-pressed",String(Boolean(version.is_pinned)));
        row.classList.toggle("is-pinned",Boolean(version.is_pinned));
        message.textContent=version.is_pinned?"Version pinned to the top of your history.":"Version removed from pinned items.";
       }catch(error){message.textContent=error.message||"Pin state could not be saved.";pinButton.textContent=version.is_pinned?"★ Pinned":"☆ Pin";}
       finally{pinButton.disabled=false;}
      });
      row.classList.toggle("is-pinned",Boolean(version.is_pinned));
      row.append(pinButton);
      const previewButton=document.createElement("button");previewButton.type="button";previewButton.className="file-version-preview";previewButton.textContent="Preview text";
      previewButton.disabled=version.extraction_status!=="completed";
      previewButton.title=previewButton.disabled?"Extract this version before previewing.":"Read the extracted text for this version";
      previewButton.addEventListener("click",async()=>{
       const existing=panel.querySelector('[data-version-preview="'+version.id+'"]');
       if(existing){existing.remove();previewButton.textContent="Preview text";return;}
       previewButton.disabled=true;previewButton.textContent="Loading…";
       const previewPanel=document.createElement("section");previewPanel.className="file-version-text-preview";previewPanel.dataset.versionPreview=version.id;
       const heading=document.createElement("b");heading.textContent="Full text · v"+version.version_number+" · "+version.original_name;
       const content=document.createElement("pre");content.className="file-version-preview-content";content.textContent="Loading extracted text…";
       const more=document.createElement("button");more.type="button";more.className="file-version-preview-more";more.textContent="Load next section";more.hidden=true;
       let offset=0,loading=false;
       const loadSection=async()=>{
        if(loading)return;loading=true;more.disabled=true;
        try{
         const params=new URLSearchParams({offset:String(offset),limit:"12000"});
         const result=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/versions/"+encodeURIComponent(version.id)+"/preview?"+params.toString());
         const part=result.preview;
         if(offset===0)content.textContent=part.text;else content.textContent+="\n"+part.text;
         offset+=part.text.length;more.hidden=!part.hasMore;
         content.setAttribute("aria-label","Extracted document text, version "+version.version_number);
        }catch(error){content.textContent=error.message||"Version preview could not be loaded.";more.hidden=true;}
        finally{loading=false;more.disabled=false;}
       };
       more.addEventListener("click",loadSection);
       previewPanel.append(heading,content,more);panel.append(previewPanel);
       await loadSection();
       previewButton.textContent="Hide preview";
       previewButton.disabled=false;
      });
      row.append(previewButton);
      if(!version.is_current){
       const compare=document.createElement("button");compare.type="button";compare.className="file-version-compare";compare.textContent="Compare with current";
       compare.disabled=version.extraction_status!=="completed"||currentVersion?.extraction_status!=="completed";
       compare.title=compare.disabled?"Extract text from both versions before comparing.":"Compare this version with the current version";
       compare.addEventListener("click",async()=>{
        compare.disabled=true;compare.textContent="Comparing…";
        try{
         const query=new URLSearchParams({left:version.id,right:currentVersion.id});
         const result=await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/versions/compare?"+query.toString());
         const oldPanel=panel.querySelector(".file-version-diff");if(oldPanel)oldPanel.remove();
         const diffPanel=document.createElement("section");diffPanel.className="file-version-diff";
         const heading=document.createElement("h4");heading.textContent="v"+result.left.versionNumber+" → v"+result.right.versionNumber;
         const summary=document.createElement("p");summary.className="file-diff-summary";
         summary.textContent=result.diff.identical?"No text changes found.":"Previous region: "+result.diff.beforeChangedLines+" lines · Current region: "+result.diff.afterChangedLines+" lines";
         diffPanel.append(heading,summary);
         if(!result.diff.identical){
          const columns=document.createElement("div");columns.className="file-diff-columns";
          const before=document.createElement("section");const beforeTitle=document.createElement("b");beforeTitle.textContent="Previous · v"+result.left.versionNumber;
          const beforeText=document.createElement("pre");beforeText.className="file-diff-removed";beforeText.textContent=result.diff.beforeChanged.map((line,index)=>(result.diff.commonPrefixLines+index+1)+"  − "+line).join("\n")||"No removed lines";
          before.append(beforeTitle,beforeText);
          const after=document.createElement("section");const afterTitle=document.createElement("b");afterTitle.textContent="Current · v"+result.right.versionNumber;
          const afterText=document.createElement("pre");afterText.className="file-diff-added";afterText.textContent=result.diff.afterChanged.map((line,index)=>(result.diff.commonPrefixLines+index+1)+"  + "+line).join("\n")||"No added lines";
          after.append(afterTitle,afterText);columns.append(before,after);diffPanel.append(columns);
         }
         panel.append(diffPanel);
        }catch(error){message.textContent=error.message||"Version comparison failed.";}
        finally{compare.disabled=false;compare.textContent="Compare with current";}
       });
       row.append(compare);
       const restore=document.createElement("button");restore.type="button";restore.className="file-version-restore";restore.textContent="Restore";
       restore.addEventListener("click",async()=>{
        if(!window.confirm("Restore version "+version.version_number+" as the current document?"))return;
        restore.disabled=true;restore.textContent="Restoring…";
        try{await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/versions/"+encodeURIComponent(version.id)+"/restore",{method:"POST"});message.textContent="Version "+version.version_number+" restored.";await loadFiles();}
        catch(error){message.textContent=error.message||"Version could not be restored.";restore.disabled=false;restore.textContent="Restore";}
       });
       row.append(restore);
      }
      panel.append(row);
     }
     if(!versions.length){const empty=document.createElement("small");empty.textContent="No version history yet.";panel.append(empty);}
     item.append(panel);
    }catch(error){message.textContent=error.message||"Version history could not be loaded.";}
    finally{versionsButton.disabled=false;versionsButton.textContent="Versions";}
   });
   newVersionButton.addEventListener("click",()=>{
    const picker=document.createElement("input");picker.type="file";picker.accept="."+((file.original_name.split(".").pop()||"").toLowerCase());
    picker.addEventListener("change",async()=>{
     if(!picker.files?.length)return;
     newVersionButton.disabled=true;newVersionButton.textContent="Uploading…";
     try{
      const body=new FormData();body.append("file",picker.files[0]);
      await fileRequest("/api/files/"+encodeURIComponent(file.id)+"/versions",{method:"POST",body});
      message.textContent="New version saved. Previous versions remain in history.";await loadFiles();
     }catch(error){message.textContent=error.message||"New version could not be uploaded.";}
     finally{newVersionButton.disabled=false;newVersionButton.textContent="Upload new version";}
    },{once:true});
    picker.click();
   });
   renameFileButton.addEventListener("click",async()=>{
    const currentName=file.original_name;
    const nextName=window.prompt("Rename document (keep "+(currentName.match(/\.[^.]+$/)?.[0]||"the file extension")+"):",currentName);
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
   actions.append(collectionSelect,editTagsButton,extract);if(chunkButton)actions.append(chunkButton);actions.append(versionsButton,newVersionButton,shareButton,manageSharesButton,renameFileButton,remove);item.append(selectBox,details,actions);list.append(item);updateSelection();
  }
 if(nextFileCursor){
  const more=document.createElement("button");more.type="button";more.className="file-load-more";more.textContent="Load more files";
  more.addEventListener("click",()=>loadFiles({append:true}));list.append(more);
 }
}
let fileSearchDebounce=null;
fileSearch?.addEventListener("input",()=>{clearTimeout(fileSearchDebounce);fileSearchDebounce=setTimeout(()=>loadFiles(),250);});
collectionFilter?.addEventListener("change",()=>loadFiles());
tagFilter?.addEventListener("change",()=>loadFiles());
form?.addEventListener("submit",async event=>{
 event.preventDefault();if(!input.files?.length||!form.reportValidity())return;
 button.disabled=true;message.textContent="Uploading securely…";
 try{const body=new FormData();body.append("file",input.files[0]);await fileRequest("/api/files",{method:"POST",body});input.value="";message.textContent="File uploaded to your private account storage.";await loadFiles();}
 catch(error){message.textContent=error.message||"Upload failed.";}
 finally{button.disabled=false;}
});
document.addEventListener("hira-auth-changed",event=>{
 if(event.detail?.user)loadFiles();
 else{list.replaceChildren();collectionList?.replaceChildren();collections=[];const note=document.createElement("p");note.textContent="Sign in to manage your files.";list.append(note);message.textContent="";input.value="";}
});
