/* Original-layout TFC client migration adapter.
 * Staging-only, no Apps Script, no Vancouver Finance Company resources.
 * The original client-dashboard.html visual markup, carousel and PDF
 * generator remain unchanged in the preview.
 */
(() => {
"use strict";
const API="https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-crm-staging";
const CONFIG={apiKey:"AIzaSyAXIObBDa-i8W_wAUtt43FXracH7ezPhlA",
 authDomain:"toronto-finance-company-auth.firebaseapp.com",
 projectId:"toronto-finance-company-auth",
 appId:"1:494379883061:web:54acfe2bc5b27f8fa36f7c",
 messagingSenderId:"494379883061"};
let firebasePromise=null,appCache=[];
async function firebase(){
 if(!firebasePromise)firebasePromise=(async()=>{
  const [app,lib]=await Promise.all([
   import("https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js"),
   import("https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js")]);
  const auth=lib.getAuth(app.initializeApp(CONFIG));
  await new Promise(resolve=>{const unsub=lib.onAuthStateChanged(auth,()=>{unsub();resolve()},()=>resolve())});
  return {auth,lib};
 })();
 return firebasePromise;
}
async function request(path,method="GET",body,publicPath=false){
 const {auth}=await firebase();
 const token=publicPath?null:await auth.currentUser?.getIdToken();
 if(!publicPath&&!token)throw Error("Please sign in to your secure TFC account.");
 const response=await fetch(API+path,{
  method,cache:"no-store",
  headers:{...(token?{"Authorization":"Bearer "+token}:{}),
   ...(body===undefined?{}:{"Content-Type":"application/json"})},
  body:body===undefined?undefined:JSON.stringify(body)
 });
 let data;try{data=await response.json()}catch{throw Error("Unexpected response: HTTP "+response.status)}
 if(!response.ok||!data.ok)throw Error((data.error||"Request failed")+" (HTTP "+response.status+")");
 return data;
}
async function findApplication(ref){
 // Validate the current Firebase session before reading or changing this client's file.
 // Never expose internal account roles or administrative details in client messages.
 const session=await request("/admin/status");
 if(session.admin)throw Error("Please sign in with the Google account used to create this application.");
 const r=await request("/applications");
 appCache=r.applications||[];
 return appCache.find(a=>String(a.id)===String(ref)||String(a.application_ref)===String(ref));
}
async function getClient(ref){
 const a=await findApplication(ref);
 if(!a)throw Error("Your financing application was not found in your account.");
 const snapshot=await request("/applications/"+a.id+"/dashboard");
 const row=snapshot.application,meta=row.application_data||{};
 const messages=(snapshot.messages||[]).map(m=>({
  // Match the optimistic outgoing bubble's request ID to the saved message.
  // The database UUID remains canonical for admin/audit; the client's local
  // request ID is only used to reconcile that client's pending message.
  id:m.sender_role==="client"&&m.idempotency_key?m.idempotency_key:m.id,
  serverId:m.id,
  sender:m.sender_role==="client"?"CLIENT":"ADVISOR",
  message:m.body,at:m.created_at}));
 return {
  applicationId:row.application_ref,name:row.client_name,email:row.client_email,
  phone:row.phone||"",business:row.business_name||"",requested:row.requested_amount||0,
  status:row.status||"Account Created",created:row.created_at,updated:row.updated_at,
  signatureConfirmed:snapshot.signature_confirmed===true,
  statements:Number(snapshot.statements_count||0),
  chatHistory:JSON.stringify(messages),advisor:meta.advisor||"",
  messageTitle:meta.messageTitle||"",messageBody:meta.messageBody||"",
  approvedAmount:meta.approvedAmount||"",quote:meta.quote||"",term:meta.term||"",
  paymentFrequency:meta.paymentFrequency||"",paymentAmount:meta.paymentAmount||"",
  numberPayments:meta.numberPayments||"",totalRepayment:meta.totalRepayment||"",
  documentsRequested:meta.documentsRequested||"",
  additionalDocsEnabled:meta.additionalDocsEnabled===true,
  clientDecision:meta.clientDecision||"",clientDecisionNote:meta.clientDecisionNote||"",
  clientDecisionAt:meta.clientDecisionAt||"",notes:"",
  documents:(snapshot.documents||[]).map(d=>({name:d.document_label||d.original_name,
    category:d.category,date:d.created_at}))
 };

}
async function authorizeCurrentClient(){
 const {auth}=await firebase();
 if(!auth.currentUser?.emailVerified)
  throw Error("Please verify your Firebase email to use the portal.");
 const status=await request("/admin/status");
 if(status.admin)throw Error("Please sign in with the account used for your financing application.");
 let r=await request("/applications");
 if(!(r.applications||[]).length){
  await request("/session/ensure-client","POST",{display_name:auth.currentUser?.displayName||""});
  r=await request("/applications");
 }
 if(!(r.applications||[]).length)
  throw Error("Unable to initialize your secure client application.");
 return {ok:true,data:await getClient(r.applications[0].id)};
}
async function action(name,params={}){
 try{
  switch(name){
   case "health":return await request("/health","GET",undefined,true);
   case "clientLogin":{
    const {auth,lib}=await firebase();
    await lib.signInWithEmailAndPassword(auth,String(params.email||""),String(params.password||""));
    return await authorizeCurrentClient();
   }
   case "clientGoogleLogin":{
    const {auth,lib}=await firebase();
    const provider=new lib.GoogleAuthProvider();
    provider.setCustomParameters({prompt:"select_account"});
    try{
     await lib.signInWithPopup(auth,provider);
    }catch(error){
     if(["auth/popup-blocked","auth/operation-not-supported-in-this-environment"].includes(error?.code||"")){
      await lib.signInWithRedirect(auth,provider);
      return {ok:true,redirecting:true};
     }
     throw error;
    }
    const signedIn=await authorizeCurrentClient();
    signedIn.needsBusinessProfile=!signedIn.data.business?.trim()||
      String(signedIn.data.phone||"").replace(/[^0-9]/g,"").length<7;
    return signedIn;
   }
   case "clientGoogleRedirectResult":{
    const {auth,lib}=await firebase();
    const result=await lib.getRedirectResult(auth);
    if(result){
      const signedIn=await authorizeCurrentClient();
      signedIn.needsBusinessProfile=!signedIn.data.business?.trim()||
        String(signedIn.data.phone||"").replace(/[^0-9]/g,"").length<7;
      return signedIn;
    }
    return {ok:true,redirecting:false,no_redirect:true};
   }
   case "completeBusinessProfile":{
    const app=await findApplication(params.applicationId);
    if(!app)throw Error("Your TFC application was not found.");
    await request("/applications/"+app.id+"/business-profile","POST",{
      business_name:String(params.business||"").trim(),phone:String(params.phone||"").trim()
    });
    return {ok:true,data:await getClient(app.id)};
   }
   case "getClient":
    return {ok:true,data:await getClient(params.applicationId)};
   case "clientChatSend":{
    const a=await findApplication(params.applicationId);
    if(!a)throw Error("Application not found");
    await request("/applications/"+a.id+"/messages","POST",{
      body:params.message,idempotency_key:params.messageId||crypto.randomUUID()
    });
    return {ok:true,data:await getClient(a.id)};
   }
   case "clientDecision":{
    const a=await findApplication(params.applicationId);
    if(!a)throw Error("Application not found");
    await request("/applications/"+a.id+"/decision","POST",{
      decision:params.decision,note:params.note||"",
      idempotency_key:params.messageId||crypto.randomUUID()
    });
    return {ok:true,data:await getClient(a.id)};
   }
   default:return {ok:false,error:"Client staging does not support action: "+name};
  }
 }catch(e){return {ok:false,error:e?.message||"The secure client request failed"};}
}
const MIME={
 pdf:"application/pdf",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",
 heic:"image/heic",heif:"image/heif",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
 xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};
async function uploadDocument(file,type,ref){
 const app=await findApplication(ref);if(!app)throw Error("Client file not found");
 const extension=String(file.name).toLowerCase().split(".").pop();
 const mime=MIME[extension];if(!mime)throw Error("This file type is not supported.");
 if(file.size<1||file.size>20*1024*1024)throw Error("File must be smaller than 20 MB.");
 if(type==="statement"&&mime!=="application/pdf")
  throw Error("Bank statements must be PDF files.");
 // Preserve the client's selected document folder in Supabase.
 // Never silently route Identification or Financial Statements to Other Documents.
 const folders={
  statement:"Bank Statements",
  identification:"Identification",
  financial:"Financial Statements",
  other:"Other Documents",
  document:"Other Documents",
  registration:"Business Registration",
  tax:"Tax Documents",
  property:"Property Documents",
  applications:"Applications"
 };
 const category=folders[String(type||"").toLowerCase()];
 if(!category)throw Error("Select a valid document folder before uploading.");
 const labels={
  "Bank Statements":"Bank Statement",
  "Identification":"Identification",
  "Financial Statements":"Financial Statement",
  "Other Documents":"Supporting Document",
  "Business Registration":"Business Registration",
  "Tax Documents":"Tax Document",
  "Property Documents":"Property Document",
  "Applications":"Application Document"
 };
 const intent=await request("/applications/"+app.id+"/documents/intent","POST",{
   name:file.name,document_label:labels[category]+" — "+file.name,
   category,mime_type:mime,size_bytes:file.size
 });
 const response=await fetch(intent.signed_url,{
  method:"PUT",headers:{"Content-Type":mime},body:file
 });
 if(!response.ok)throw Error("Secure upload failed: HTTP "+response.status);
 const done=await request("/applications/"+app.id+"/documents/complete","POST",{
  intent_id:intent.intent_id
 });
 return done;
}
async function submitSignedPDF(pdf,ref,formFields={}){
 const app=await findApplication(ref);if(!app)throw Error("Application not found");
 // Preserve the original signed form data in the same application record.
 const allowed=["legalName","nature","employees","revenue","businessAddress",
   "registrationYear","bank","ownerName","dob","phone","ownerAddress"];
 const fields={};
 for(const key of allowed){
  if(formFields[key]!==undefined&&formFields[key]!==null)
   fields[key]=String(formFields[key]).slice(0,2800);
 }
 if(Object.keys(fields).length){
  await request("/applications/"+app.id+"/client-form","POST",{fields});
 }
 const blob=pdf.blob;
 if(!(blob instanceof Blob))throw Error("Signed PDF is missing");
 const audit=pdf.audit||{};
 if(!audit.combinedConsentAccepted)throw Error("Consent must be accepted.");
 const intent=await request("/applications/"+app.id+"/signed/intent","POST",{
  document_id:String(audit.documentId||""),
  signer_name:String(audit.signer||""),
  signature_method:audit.signatureMethod,
  consent_accepted:true,consent_version:"tfc-business-application-2026-12",
  size_bytes:blob.size
 });
 if(intent.already_submitted)return intent;
 const uploaded=await fetch(intent.signed_url,{
  method:"PUT",headers:{"Content-Type":"application/pdf"},body:blob});
 if(!uploaded.ok)throw Error("Secure signed PDF upload failed: HTTP "+uploaded.status);
 return request("/applications/"+app.id+"/signed/complete","POST",{
  intent_id:intent.intent_id
 });
}
window.TFC_STAGE_CLIENT={
 action,uploadDocument,submitSignedPDF,logout:async()=>{
  const {auth,lib}=await firebase();await lib.signOut(auth)
 }};
})();
