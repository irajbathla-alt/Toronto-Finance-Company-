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
  statements:Number(row.bank_statements_count??0),advisor:meta.advisor||"",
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
      (r.notification||{attempted:true,sent:false,error:"Email delivery has not been confirmed."}):
      {attempted:false,sent:false}};
   }
   case "adminSmtpTest":{
    const r=await request("/admin/email/smtp-test","POST",{});
    return {ok:true,accepted:r.accepted===true,recipient:r.recipient||""};
   }
   case "adminGetDocumentLink":{
    const id=String(payload.documentId||"");
    if(!/^[0-9a-f-]{36}$/i.test(id))
      throw Error("Select a valid document.");
    const disposition=payload.preview===true?"?disposition=inline":"";
    const r=await request("/documents/"+encodeURIComponent(id)+"/download"+disposition);
    return {ok:true,url:r.signed_url,expires_in_seconds:r.expires_in_seconds};
   }
   case "getDocuments":
   case "adminGetSubmissionDocuments":{
    const r=await request("/applications/"+idFor(payload.applicationId)+"/documents");
    return {ok:true,data:r.documents.map(d=>({id:d.id,fileId:d.id,
     name:d.document_label||d.original_name,fileName:d.original_name,
     date:d.created_at,created:d.created_at,type:d.category,category:d.category,
     mimeType:d.mime_type||"",size:d.size_bytes}))};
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
    return {ok:true,duplicate:!!r.duplicate,
      notification:r.notification||{attempted:true,sent:false,error:"Email delivery has not been confirmed."}};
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
   case "adminLenderSubmissionHistory":{
    const ref=String(payload.applicationId||"");
    const r=await request("/admin/applications/"+idFor(ref)+"/lender-submissions");
    return {ok:true,data:(r.submissions||[]).map(item=>({
      id:item.id,lenderId:item.lender_id,lenderName:item.lender_name,
      status:item.status||"unknown",documentCount:Number(item.document_count||0),
      createdAt:item.created_at
    }))};
   }
   case "adminSendLenderPackage":{
    let lenderIds,fileIds;
    try{
      lenderIds=JSON.parse(String(payload.lenderIds||"[]"));
      fileIds=JSON.parse(String(payload.fileIds||"[]"));
    }catch{return {ok:false,error:"Invalid lender or document selection"};}
    if(!Array.isArray(lenderIds)||!Array.isArray(fileIds)||
       lenderIds.length<1||lenderIds.length>4||fileIds.length<1||
       fileIds.length>12||new Set(lenderIds).size!==lenderIds.length||
       new Set(fileIds).size!==fileIds.length)
       return {ok:false,error:"Select up to four lenders and twelve documents without duplicates."};
    const appId=idFor(payload.applicationId);
    const sent=[],failed=[];
    const attachments=[];
    for(const lenderId of lenderIds){
      try{
        const key="lender:"+crypto.randomUUID().replace(/-/g,"");
        const r=await request("/admin/applications/"+appId+"/lender-submissions","POST",{
          lender_id:String(lenderId),selected_document_ids:fileIds,
          idempotency_key:key,
          company_name:String(payload.companyName||""),
          subject:String(payload.subject||""),
          body:String(payload.body||"")
        });
        if(r.email_sent!==true)throw Error("SMTP did not confirm acceptance");
        const lender=String(lenderId);
        sent.push({id:lender,name:r.lender_name||r.recipient,email:r.recipient});
        if(Array.isArray(r.attachments))
          r.attachments.forEach(name=>{if(!attachments.some(a=>a.outgoingName===name))attachments.push({outgoingName:name});});
      }catch(error){failed.push({lenderId:String(lenderId),error:error.message||"SMTP send failed"});}
    }
    return {ok:sent.length>0,sent,failed,documentCount:fileIds.length,attachments,
      error:sent.length?"":(failed[0]?.error||"No lender email accepted")};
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
