/* Toronto Finance Company staging-only API bridge.
 * Preserves original admin.html layout; never calls Apps Script or VFC.
 * Not a production entrypoint until the entire action map passes QA.
 */
(() => {
"use strict";
const API="https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-crm-staging";
const FB={apiKey:"AIzaSyAXIObBDa-i8W_wAUtt43FXracH7ezPhlA",
 authDomain:"toronto-finance-company-auth.firebaseapp.com",
 projectId:"toronto-finance-company-auth",
 appId:"1:494379883061:web:54acfe2bc5b27f8fa36f7c",
 messagingSenderId:"494379883061"};
let bootPromise=null;const rawByRef=new Map();
async function firebase(){
 if(!bootPromise)bootPromise=(async()=>{
  const [app,lib]=await Promise.all([
   import("https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js"),
   import("https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js")
  ]);
  // Isolate the administrator session from client Apply / Login / Dashboard.
  const instance=app.initializeApp(FB,"tfc-admin-portal");
  const auth=lib.getAuth(instance);
  await new Promise(resolve=>{const stop=lib.onAuthStateChanged(auth,()=>{stop();resolve()},()=>resolve())});
  return {auth,lib};
 })();
 return bootPromise;
}
async function request(path,method="GET",body,requiresAuth=true){
 const {auth}=await firebase();
 const token=requiresAuth?await auth.currentUser?.getIdToken():null;
 if(requiresAuth&&!token)throw Error("Please sign in to your TFC Firebase administrator account.");
 const response=await fetch(API+path,{method,cache:"no-store",headers:{
   ...(token?{"Authorization":"Bearer "+token}:{}),
   ...(body===undefined?{}:{"Content-Type":"application/json"})},
   body:body===undefined?undefined:JSON.stringify(body)});
 let result;
 try{result=await response.json()}catch{throw Error("Unexpected Supabase response: HTTP "+response.status)}
 if(!response.ok||!result.ok)
  throw Error((result.error||"Request failed")+" (HTTP "+response.status+")");
 return result;
}
function idFor(ref){const row=rawByRef.get(String(ref||""));if(!row)throw Error("Open or refresh the client file first.");return row.id}
function legacy(row){
 const meta=row.application_data||{};
 return {
  applicationId:row.application_ref||row.id,
  name:row.client_name,email:row.client_email,phone:row.phone||"",
  business:row.business_name||"",requested:row.requested_amount||0,
  status:row.status||"Account Created",created:row.created_at,updated:row.updated_at,
  statements:meta.statements||0,advisor:meta.advisor||"",
  approvedAmount:meta.approvedAmount||"",quote:meta.quote||"",term:meta.term||"",
  paymentFrequency:meta.paymentFrequency||"",paymentAmount:meta.paymentAmount||"",
  numberPayments:meta.numberPayments||"",totalRepayment:meta.totalRepayment||"",
  documentsRequested:meta.documentsRequested||"",notes:meta.notes||"",
  additionalDocsEnabled:meta.additionalDocsEnabled||false,
  clientDecision:meta.clientDecision||"",clientDecisionNote:meta.clientDecisionNote||"",
  clientDecisionAt:meta.clientDecisionAt||"",
  messageTitle:meta.messageTitle||"",messageBody:meta.messageBody||"",
  chatHistory:JSON.stringify(row.chat_history||[]),driveUrl:"",application_data:meta
 };
}
async function call(action,payload={}){
 try{
  switch(action){
   case "health":return await request("/health","GET",undefined,false);
   case "adminLogin":{
    const {auth,lib}=await firebase();
    await lib.signInWithEmailAndPassword(auth,String(payload.email||""),String(payload.password||""));
    const status=await request("/admin/status");
    if(!status.admin){await lib.signOut(auth);throw Error("This account is not authorized for TFC admin.");}
    return {ok:true,adminToken:"tfc-firebase-stage"};
   }
   case "adminStatus":{
    const r=await request("/admin/status");
    return {ok:r.admin,admin:r.admin};
   }
   case "adminList":{
    const r=await request("/admin/applications");
    rawByRef.clear();
    for(const row of r.applications)rawByRef.set(String(row.application_ref),row);
    return {ok:true,data:r.applications.map(legacy)};
   }
   case "adminUpdate":
   case "adminUpdateAndNotify":{
    const id=idFor(payload.applicationId),raw=rawByRef.get(String(payload.applicationId));
    const fields={};
    for(const k of ["business","status","advisor","approvedAmount","quote","term",
     "paymentFrequency","paymentAmount","numberPayments","totalRepayment",
     "documentsRequested","notes","additionalDocsEnabled","messageTitle","messageBody"]){
      if(payload[k]!==undefined)fields[k]=k==="additionalDocsEnabled"?
        ["true","1","yes"].includes(String(payload[k]).toLowerCase()):String(payload[k]);
    }
    const notify=action==="adminUpdateAndNotify";
    const r=await request("/applications/"+id+"/admin-update","POST",{
      fields,send_email:notify,expected_updated_at:raw.updated_at,
      ...(notify?{idempotency_key:crypto.randomUUID()}:{} )
    });
    const fresh=await request("/admin/applications/"+id);
    const updated={...fresh.application,chat_history:raw.chat_history||[]};
    rawByRef.set(String(payload.applicationId),updated);
    return {ok:true,data:legacy(updated),notification:notify?
      {attempted:true,sent:false,error:"Email is queued but provider delivery has not been enabled"}:
      {attempted:false,sent:false}};
   }
   case "adminGetDocumentLink":{
    const id=String(payload.documentId||"");
    if(!/^[0-9a-f-]{36}$/i.test(id))
      throw Error("Select a valid document.");
    const r=await request("/documents/"+encodeURIComponent(id)+"/download");
    return {ok:true,url:r.signed_url,expires_in_seconds:r.expires_in_seconds};
   }
   case "getDocuments":
   case "adminGetSubmissionDocuments":{
    const r=await request("/applications/"+idFor(payload.applicationId)+"/documents");
    return {ok:true,data:r.documents.map(d=>({id:d.id,fileId:d.id,
     name:d.document_label||d.original_name,fileName:d.original_name,
     date:d.created_at,created:d.created_at,type:d.category,category:d.category,
     size:d.size_bytes}))};
   }
   case "adminGetAudit":{
    const r=await request("/applications/"+idFor(payload.applicationId)+"/history");
    const kinds={document_uploaded:"DOCUMENT_UPLOADED",status_changed:"STATUS_CHANGED",
      application_created:"APPLICATION_CREATED",message_sent:"MESSAGE_SENT"};
    return {ok:true,data:(r.events||[]).map(e=>({
      id:e.id,action:kinds[e.type]||String(e.type||"ACTIVITY").toUpperCase(),
      summary:e.type==="document_uploaded"?
        "Document uploaded: "+String(e.label||"File"):e.type==="status_changed"?
        "Application status changed":String(e.label||"Activity"),
      actorType:e.uploaded_by==="client"?"CLIENT":e.uploaded_by==="admin"?"ADMIN":"SYSTEM",
      actorId:"",created:e.at,at:e.at,field:e.type==="status_changed"?"status":
        e.type==="document_uploaded"?"document":"",
      oldValue:e.previous_status||"",
      newValue:e.type==="document_uploaded"?
        ((e.category||"Documents")+" • "+(e.file_name||"File")):
        (e.new_status||"")
    }))};
   }
   case "adminChatSend":{
    const ref=String(payload.applicationId||"");
    const r=await request("/applications/"+idFor(ref)+"/messages","POST",{
      body:String(payload.message||payload.messageBody||""),
      idempotency_key:String(payload.messageId||crypto.randomUUID())
    });
    return {ok:true,duplicate:!!r.duplicate,notification:{
      attempted:true,sent:false,error:"Email sending is not configured"}};
   }
   case "adminListLenders":{
    const r=await request("/admin/lenders");
    return {ok:true,data:r.lenders.filter(x=>x.active).map(x=>({
     lenderId:x.id,name:x.name,email:x.submission_email||"",
     contactName:x.guidelines?.contactName||"",notes:x.guidelines?.notes||"",
     active:x.active
    }))};
   }
   case "adminSaveLender":{
    const existing=String(payload.lenderId||"").trim();
    const data={
     name:String(payload.name||""),
     submission_email:String(payload.email||""),
     guidelines:{contactName:String(payload.contactName||"").slice(0,200),
       notes:String(payload.notes||"").slice(0,5000)}
    };
    const r=existing?
      await request("/admin/lenders/"+encodeURIComponent(existing),"PATCH",data):
      await request("/admin/lenders","POST",data);
    return {ok:true,lenderId:r.lender_id};
   }
   case "adminDeleteLender":{
    const id=String(payload.lenderId||"");
    await request("/admin/lenders/"+encodeURIComponent(id),"DELETE");
    return {ok:true};
   }
   case "adminSendLenderPackage":{
    const lenderIds=typeof payload.lenderIds==="string"?
      JSON.parse(payload.lenderIds):payload.lenderIds;
    const fileIds=typeof payload.fileIds==="string"?
      JSON.parse(payload.fileIds):payload.fileIds;
    if(!Array.isArray(lenderIds)||!lenderIds.length||
       !Array.isArray(fileIds)||!fileIds.length)
      throw Error("Choose a lender and at least one document.");
    const outcomes=[];
    for(const lenderId of lenderIds){
      const r=await request("/admin/applications/"+idFor(payload.applicationId)+"/lender-submissions","POST",{
       lender_id:lenderId,selected_document_ids:fileIds,
       idempotency_key:"tfc-"+crypto.randomUUID()
      });
      outcomes.push({lenderId,submissionId:r.submission_id,queued:!!r.email_queued});
    }
    // Never label queued staging messages as "sent" or clear the selected files.
    return {ok:true,sent:[],failed:[{error:
      "Lender packages recorded for "+outcomes.length+" lender(s), but email delivery is not enabled in staging. No lender emails were sent."}],
      documentCount:fileIds.length,queued:outcomes};
   }
   case "adminEnsureDrive":
    return {ok:false,error:"Documents are now in private Supabase folders; the old Google Drive button is inactive in staging."};
   default:
    return {ok:false,error:"Staging backend does not support the legacy action: "+action};
  }
 }catch(e){return {ok:false,error:e?.message||"Staging request failed"};}
}
window.TFC_STAGE_API=call;
window.TFC_STAGE_SIGNOUT=async()=>{const {auth,lib}=await firebase();await lib.signOut(auth)};
window.TFC_STAGE_CHECK=async()=>{const r=await call("adminStatus");return !!r.ok};
})();
