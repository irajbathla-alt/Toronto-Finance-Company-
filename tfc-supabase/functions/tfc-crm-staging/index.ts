// TFC STAGING ONLY. Not linked from production pages.
// Firebase ID tokens are verified cryptographically against Google's public JWKS.
// Gateway verification is disabled because Firebase third-party JWTs require our
// own issuer/audience verification for this function. NEVER trust decoded-only JWTs.
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.10.0";
import { createClient } from "npm:@supabase/supabase-js@2.49.10";

const PROJECT_ID = "toronto-finance-company-auth";
const SUPABASE_PROJECT = "rhevzapnzfceecfwvicp";
const ISSUER = `https://securetoken.google.com/${PROJECT_ID}`;
const JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
);
const ALLOWED_ORIGINS = new Set([
  "https://torontofinancecompany.com",
  "https://www.torontofinancecompany.com",
  "https://irajbathla-alt.github.io"
]);
const CORS = {
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  Vary: "Origin",
};
function adminDb() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (url !== `https://${SUPABASE_PROJECT}.supabase.co` || !key) {
    throw new Error("Staging project is not configured securely");
  }
  return createClient(url, key, {auth:{persistSession:false,autoRefreshToken:false}});
}
// Storage uses virtual directories. A private marker initializes the
// client-name/TFC-number prefix immediately, without creating public files.
async function initializeClientFolders(db: ReturnType<typeof adminDb>,prefix:string):Promise<boolean>{
  if(!prefix || prefix.length>260 || prefix.includes("..") || prefix.startsWith("/"))return false;
  let complete=true;
  for(const bucket of ["tfc-client-documents","tfc-signed-applications"]){
    const marker=prefix+"/.folder";
    const {error}=await db.storage.from(bucket).upload(marker,new Blob(["TFC private client folder\n"],{type:"text/plain"}),{
      contentType:"text/plain",upsert:false
    });
    if(error && !(/already exists|duplicate|resourcealreadyexists/i).test(error.message||"")){
      console.error("TFC staging folder initialization failed",bucket,error.message);
      complete=false;
    }
  }
  return complete;
}
async function firebaseUser(req: Request) {
  const header = req.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return null;
  const token = header.slice(7);
  if (token.length > 10000 || token.split(".").length !== 3) return null;
  try {
    const {payload} = await jwtVerify(token,JWKS,{
      issuer: ISSUER, audience: PROJECT_ID, algorithms:["RS256"],
      clockTolerance: 10
    });
    if (typeof payload.sub !== "string" || payload.sub.length < 1 || payload.sub.length > 128) return null;
    // Firebase login tokens need not carry a Supabase Postgres role when
    // verified by this server-side gateway. Direct Supabase client access
    // still requires the role claim and is intentionally not enabled.
    const email = payload.email;
    if (typeof email !== "string" || email.length > 320 || !email.includes("@")) return null;
    return {uid:payload.sub,email,emailVerified:payload.email_verified === true};
  } catch (_) { return null; }
}
function validAppRef(ref: unknown): ref is string {
  return typeof ref === "string" && /^TFC-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ref);
}
Deno.serve(async(req: Request) => {
  const origin = req.headers.get("origin");
  // CORS must reflect the *requesting* trusted origin, not the old GitHub Pages host.
  // Do not store origin in mutable global state; Edge Function requests may overlap.
  const headers = { ...CORS, "Access-Control-Allow-Origin": origin || "https://torontofinancecompany.com" };
  const respond = (data: unknown, status = 200) => new Response(
    JSON.stringify(data), {
      status, headers: {...headers, "Content-Type":"application/json", "Cache-Control":"no-store"}
    }
  );
  const deny = () => respond({ok:false,error:"Unauthorized"},401);
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return new Response(JSON.stringify({ok:false,error:"Origin not permitted"}), {
      status:403,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}
    });
  }
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers});

  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname.endsWith("/health")) {
    return respond({ok:true,service:"tfc-crm-staging",production:false,project:SUPABASE_PROJECT});
  }
  const user = await firebaseUser(req);
  if (!user) return deny();
  try {
    const db = adminDb();
    // Never infer admin authorization from email strings or browser-supplied
    // Firebase custom claims. A trusted operator must first pin the verified
    // admin Firebase UID to the server-only allowlist in Supabase.
    let admin = false;
    if (user.emailVerified && user.email.toLowerCase() === "info@torontofinancecompany.com") {
      const {data:grant,error:grantError} = await db.from("tfc_admin_access")
        .select("firebase_uid").eq("firebase_uid",user.uid)
        .eq("email","info@torontofinancecompany.com").eq("enabled",true).maybeSingle();
      if(grantError) throw grantError;
      admin = !!grant;
    }
    if (req.method === "GET" && url.pathname.endsWith("/me")) {
      return respond({ok:true,uid:user.uid,email:user.email,admin,verified:user.emailVerified});
    }
    if (req.method === "GET" && url.pathname.endsWith("/admin/status")) {
      return respond({
        ok:true,admin,verified:user.emailVerified,
        eligible_email:user.emailVerified && user.email.toLowerCase()==="info@torontofinancecompany.com",
        needs_manual_grant:!admin
      });
    }
    // First verified client login: enrollment and exactly one initial
    // application happen transactionally on the server. Admins are never
    // silently enrolled as clients.
    if(url.pathname.endsWith("/session/ensure-client") && req.method==="POST"){
      if(!user.emailVerified)return respond({ok:false,error:"Email verification required"},403);
      if(admin)return respond({ok:false,error:"Administrator account: use the Admin Portal",admin:true},403);
      const raw=await req.text();
      if(raw.length>2000)return respond({ok:false,error:"Request too large"},413);
      let value:Record<string,unknown>={};
      if(raw.trim()){try{value=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}}
      const display=typeof value.display_name==="string"?value.display_name.trim().slice(0,200):"";
      const {data,error}=await db.rpc("tfc_staging_ensure_first_application",{
        p_firebase_uid:user.uid,p_verified_email:user.email,p_client_name:display
      });
      if(error){if(error.code==="22023")return respond({ok:false,error:"Invalid enrollment details"},400);throw error;}
      if(!data?.ok)return respond({ok:false,error:data?.reason||"Enrollment failed"},403);
      let folderReady=true;
      if(data.created){
        const {data:application,error:folderErr}=await db.from("tfc_applications")
          .select("client_folder_path").eq("id",data.application_id).single();
        if(folderErr)throw folderErr;
        folderReady=await initializeClientFolders(db,application.client_folder_path);
      }
      return respond({ok:true,...data,folders_initialized:folderReady,email_sent:false});
    }
    // Admin CRM staging endpoints are intentionally separate from the live
    // Apps Script admin portal and never send email or touch production records.
    if (url.pathname.endsWith("/admin/applications") && req.method === "GET") {
      if (!admin) return respond({ok:false,error:"Administrator access required"},403);
      const {data,error}=await db.from("tfc_applications")
        .select("id,application_ref,client_uid,client_name,client_email,business_name,phone,requested_amount,status,application_data,created_at,updated_at")
        .order("created_at",{ascending:false}).limit(200);
      if(error) throw error;
      const appIds=(data||[]).map(x=>x.id);
      const chat=new Map<string,unknown[]>();
      if(appIds.length){
        const {data:messages,error:messageErr}=await db.from("tfc_messages")
          .select("id,application_id,sender_role,body,created_at")
          .in("application_id",appIds).order("created_at",{ascending:true}).limit(1000);
        if(messageErr) throw messageErr;
        for(const m of messages||[]){
          if(!chat.has(m.application_id))chat.set(m.application_id,[]);
          chat.get(m.application_id)!.push({id:m.id,sender:m.sender_role==="client"?"CLIENT":"ADVISOR",
            message:m.body,at:m.created_at});
        }
      }
      const list=(data||[]).map(a=>({...a,chat_history:chat.get(a.id)||[]}));
      return respond({ok:true,applications:list,count:list.length,source:"supabase_staging"});
    }
    const adminAppMatch=url.pathname.match(new RegExp("/admin/applications/([0-9a-f-]{36})(?:/status)?$", "i"));
    if (adminAppMatch && (req.method==="GET" || req.method==="PATCH")) {
      if (!admin) return respond({ok:false,error:"Administrator access required"},403);
      const id=adminAppMatch[1];
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        return respond({ok:false,error:"Invalid application ID"},400);
      if(req.method==="GET" && !url.pathname.endsWith("/status")) {
        const {data,error}=await db.from("tfc_applications")
          .select("id,application_ref,client_uid,client_name,client_email,business_name,phone,requested_amount,status,application_data,created_at,updated_at")
          .eq("id",id).maybeSingle();
        if(error) throw error;
        if(!data) return respond({ok:false,error:"Application not found"},404);
        return respond({ok:true,application:data,source:"supabase_staging"});
      }
      if(req.method==="PATCH" && url.pathname.endsWith("/status")) {
        const raw=await req.text();
        if(raw.length>1024) return respond({ok:false,error:"Request too large"},413);
        let data:Record<string,unknown>;
        try {data=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
        if(typeof data.expected_status!=="string" || typeof data.new_status!=="string")
          return respond({ok:false,error:"Expected and new statuses required"},400);
        const notify=data.send_email===true;
        if(notify && (typeof data.idempotency_key!=="string"||!/^[A-Za-z0-9:_-]{8,128}$/.test(data.idempotency_key)))
          return respond({ok:false,error:"Email notification requires a unique request ID"},400);
        const {data:result,error}=await db.rpc(notify?"tfc_staging_admin_update_notify":"tfc_staging_admin_set_status",{
          p_id:id,p_expected_status:data.expected_status,
          p_new_status:data.new_status,p_actor_uid:user.uid,
          ...(notify?{p_event_key:data.idempotency_key,p_message:typeof data.message==="string"?data.message.slice(0,6000):"",
            p_send_email:true}:{})
        });
        if(error) {
          if(error.code==="22023") return respond({ok:false,error:"Invalid status"},400);
          throw error;
        }
        if(!result?.ok) return respond({ok:false,error:result?.reason||"Update failed",current_status:result?.current_status||null},result?.reason==="conflict"?409:404);
        return respond({ok:true,changed:result.changed,status:result.status,previous_status:result.previous_status||null,email_sent:false,email_queued:result.email_queued===true});
      }
      return respond({ok:false,error:"Invalid method"},405);
    }
    // In-app messages in staging: server-authorized, idempotent, transactionally
    // stored with notification and audit record. Email delivery is NOT enabled.
    const messageMatch=url.pathname.match(new RegExp("/applications/([0-9a-f-]{36})/messages$", "i"));
    if (messageMatch && (req.method==="GET" || req.method==="POST")) {
      const appId=messageMatch[1];
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(appId))
        return respond({ok:false,error:"Invalid application ID"},400);
      const {data:application,error:accessError}=await db.from("tfc_applications")
        .select("id,client_uid,client_folder_path,application_ref").eq("id",appId).maybeSingle();
      if(accessError) throw accessError;
      if(!application) return respond({ok:false,error:"Application not found"},404);
      if(!admin && application.client_uid!==user.uid)
        return respond({ok:false,error:"Application access denied"},403);
      if(req.method==="GET") {
        const {data,error}=await db.from("tfc_messages")
          .select("id,author_uid,sender_role,body,idempotency_key,created_at")
          .eq("application_id",appId).order("created_at",{ascending:true}).limit(200);
        if(error) throw error;
        return respond({ok:true,messages:data||[],email_delivery_enabled:false});
      }
      if(!user.emailVerified) return respond({ok:false,error:"Email verification required"},403);
      const raw=await req.text();
      if(raw.length>22000) return respond({ok:false,error:"Message too large"},413);
      let value:Record<string,unknown>;
      try{value=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
      if(typeof value.body!=="string"||typeof value.idempotency_key!=="string")
        return respond({ok:false,error:"Message and unique request ID required"},400);
      if(value.body.trim().length<1||value.body.trim().length>20000 ||
         !/^[A-Za-z0-9:_-]{8,128}$/.test(value.idempotency_key))
        return respond({ok:false,error:"Invalid message or request ID"},400);
      const {data:result,error}=await db.rpc("tfc_staging_post_message",{
        p_application_id:appId,p_actor_uid:user.uid,p_sender_role:admin?"admin":"client",
        p_body:value.body,p_idempotency_key:value.idempotency_key,p_admin_uid:admin?user.uid:null
      });
      if(error){if(error.code==="22023")return respond({ok:false,error:"Invalid message"},400);throw error;}
      if(!result?.ok)return respond({ok:false,error:result?.reason||"Message failed"},result?.reason==="forbidden"?403:404);
      return respond({ok:true,...result},result.duplicate?200:201);
    }
    if(url.pathname.endsWith("/notifications") && req.method==="GET") {
      const {data,error}=await db.from("tfc_notifications")
        .select("id,application_id,event_type,title,is_read,created_at")
        .eq("recipient_uid",user.uid).order("created_at",{ascending:false}).limit(50);
      if(error)throw error;
      return respond({ok:true,notifications:data||[]});
    }
    // File history available only to the owner of this application or a
    // verified administrator. Never returns private storage paths.
    const historyMatch=url.pathname.match(new RegExp("/applications/([0-9a-f-]{36})/history$", "i"));
    if(historyMatch && req.method==="GET"){
      if(!admin)return respond({ok:false,error:"Administrator access required"},403);
      const appId=historyMatch[1];
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(appId))
        return respond({ok:false,error:"Invalid application ID"},400);
      const {data:application,error:appErr}=await db.from("tfc_applications")
        .select("id,client_uid,created_at,status").eq("id",appId).maybeSingle();
      if(appErr)throw appErr;
      if(!application)return respond({ok:false,error:"Application not found"},404);
      if(!admin && application.client_uid!==user.uid)
        return respond({ok:false,error:"Application access denied"},403);
      const [docs,msgs,events]=await Promise.all([
        db.from("tfc_documents").select("id,category,original_name,document_label,document_note,uploaded_by_uid,size_bytes,created_at")
          .eq("application_id",appId).order("created_at",{ascending:false}).limit(200),
        db.from("tfc_messages").select("id,author_uid,sender_role,created_at")
          .eq("application_id",appId).order("created_at",{ascending:false}).limit(100),
        db.from("tfc_audit_logs").select("id,action,details,actor_uid,created_at")
          .eq("application_id",appId).eq("action","staging_admin_status_update")
          .order("created_at",{ascending:false}).limit(100)
      ]);
      if(docs.error||msgs.error||events.error)throw docs.error||msgs.error||events.error;
      const entries=[
        {type:"application_created",label:"Application created",at:application.created_at,id:"application:"+appId},
        ...(docs.data||[]).map(d=>({id:d.id,type:"document_uploaded",label:d.document_label||d.original_name,
          category:d.category,file_name:d.original_name,note:d.document_note||null,size_bytes:d.size_bytes,
          uploaded_by:d.uploaded_by_uid===application.client_uid?"client":"admin",at:d.created_at})),
        ...(msgs.data||[]).map(m=>({id:m.id,type:"message_sent",label:m.sender_role==="admin"?"Admin message":"Client message",
          uploaded_by:m.sender_role,at:m.created_at})),
        ...(events.data||[]).map(e=>({id:String(e.id),type:"status_changed",label:"Status changed",
          previous_status:e.details?.before||null,new_status:e.details?.after||null,uploaded_by:"admin",at:e.created_at}))
      ].sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,300);
      return respond({ok:true,events:entries,source:"supabase_staging"});
    }
    // Lender pack workflow: selected document IDs are validated in the
    // database and retained individually even when filenames coincide.
    if(url.pathname.endsWith("/admin/lenders") && (req.method==="GET"||req.method==="POST")){
      if(!admin)return respond({ok:false,error:"Administrator access required"},403);
      if(req.method==="GET"){
        const {data,error}=await db.from("tfc_lenders")
          .select("id,name,submission_email,guidelines,active").order("name");
        if(error)throw error;
        return respond({ok:true,lenders:data||[]});
      }
      const raw=await req.text();
      if(raw.length>10000)return respond({ok:false,error:"Request too large"},413);
      let v:Record<string,unknown>;
      try{v=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
      const name=typeof v.name==="string"?v.name.trim():"";
      const email=typeof v.submission_email==="string"?v.submission_email.trim().toLowerCase():"";
      if(name.length<2||name.length>150||email.length>320||
         (email.length>0 && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))||
         (v.guidelines!==undefined && (typeof v.guidelines!=="object"||Array.isArray(v.guidelines))))
        return respond({ok:false,error:"Invalid lender details"},400);
      const {data:lender,error}=await db.from("tfc_lenders")
        .insert({name,submission_email:email||null,guidelines:v.guidelines||{},active:true})
        .select("id").single();
      if(error)throw error;
      return respond({ok:true,lender_id:lender.id},201);
    }
    const lenderItem=url.pathname.match(new RegExp("/admin/lenders/([0-9a-f-]{36})$","i"));
    if(lenderItem && (req.method==="PATCH"||req.method==="DELETE")){
      if(!admin)return respond({ok:false,error:"Administrator access required"},403);
      const id=lenderItem[1];
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        return respond({ok:false,error:"Invalid lender ID"},400);
      if(req.method==="DELETE"){
        // Soft-delete keeps all lender submission and audit references intact.
        const {data,error}=await db.from("tfc_lenders")
          .update({active:false}).eq("id",id).select("id").maybeSingle();
        if(error)throw error;
        if(!data)return respond({ok:false,error:"Lender not found"},404);
        return respond({ok:true,id,active:false});
      }
      const raw=await req.text();
      if(raw.length>10000)return respond({ok:false,error:"Request too large"},413);
      let v:Record<string,unknown>;
      try{v=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
      const name=typeof v.name==="string"?v.name.trim():"";
      const email=typeof v.submission_email==="string"?v.submission_email.trim().toLowerCase():"";
      if(name.length<2||name.length>150||email.length>320||
         (email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))||
         (v.guidelines!==undefined&&(typeof v.guidelines!=="object"||Array.isArray(v.guidelines))))
        return respond({ok:false,error:"Invalid lender information"},400);
      const patch:Record<string,unknown>={name,submission_email:email||null};
      if(v.guidelines!==undefined)patch.guidelines=v.guidelines;
      const {data,error}=await db.from("tfc_lenders")
        .update(patch).eq("id",id).select("id").maybeSingle();
      if(error)throw error;
      if(!data)return respond({ok:false,error:"Lender not found"},404);
      return respond({ok:true,lender_id:id});
    }
    const lenderRoute=url.pathname.match(new RegExp("/admin/applications/([0-9a-f-]{36})/lender-submissions$","i"));
    if(lenderRoute&&(req.method==="GET"||req.method==="POST")){
      if(!admin)return respond({ok:false,error:"Administrator access required"},403);
      const id=lenderRoute[1];
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        return respond({ok:false,error:"Invalid application ID"},400);
      if(req.method==="GET"){
        const {data,error}=await db.from("tfc_lender_submissions")
          .select("id,lender_id,selected_document_ids,submission_status,created_at")
          .eq("application_id",id).order("created_at",{ascending:false}).limit(100);
        if(error)throw error;
        return respond({ok:true,submissions:data||[]});
      }
      const raw=await req.text();
      if(raw.length>4000)return respond({ok:false,error:"Request too large"},413);
      let v:Record<string,unknown>;
      try{v=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
      const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if(typeof v.lender_id!=="string"||!uuid.test(v.lender_id)||
         !Array.isArray(v.selected_document_ids)||v.selected_document_ids.length<1||
         v.selected_document_ids.length>12||
         !v.selected_document_ids.every(x=>typeof x==="string"&&uuid.test(x))||
         typeof v.idempotency_key!=="string"||
         !/^[A-Za-z0-9:_-]{8,128}$/.test(v.idempotency_key))
        return respond({ok:false,error:"Invalid lender package selection"},400);
      const {data,error}=await db.rpc("tfc_staging_create_lender_package",{
        p_application_id:id,p_admin_uid:user.uid,p_lender_id:v.lender_id,
        p_document_ids:v.selected_document_ids,p_idempotency_key:v.idempotency_key
      });
      if(error){if(error.code==="22023")return respond({ok:false,error:"Invalid lender package"},400);throw error;}
      if(!data?.ok)return respond({ok:false,error:data?.reason||"Lender package rejected"},409);
      return respond({ok:true,...data},data.duplicate?200:201);
    }
    // Verified Firebase owner only: complete first Google login's business
    // information on their EXISTING file. No extra application is created.
    const profileRoute=url.pathname.match(new RegExp("/applications/([0-9a-f-]{36})/business-profile$","i"));
    if(profileRoute && req.method==="POST"){
      if(!user.emailVerified)return respond({ok:false,error:"Email verification required"},403);
      const raw=await req.text();
      if(raw.length>1600)return respond({ok:false,error:"Request too large"},413);
      let v:Record<string,unknown>;
      try{v=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
      const business=typeof v.business_name==="string"?v.business_name.trim():"";
      const phone=typeof v.phone==="string"?v.phone.trim():"";
      if(business.length<2||business.length>200||phone.replace(/[^0-9]/g,"").length<7||
        phone.replace(/[^0-9]/g,"").length>15||phone.length>40)
        return respond({ok:false,error:"Enter a business name and valid phone number"},400);
      const {data,error}=await db.rpc("tfc_staging_complete_client_profile",{
        p_application_id:profileRoute[1],p_client_uid:user.uid,
        p_business_name:business,p_phone:phone
      });
      if(error){if(error.code==="22023")return respond({ok:false,error:"Invalid business profile"},400);throw error;}
      if(!data?.ok)return respond({ok:false,error:data?.reason||"Profile could not be saved"},
        data?.reason==="forbidden"?403:404);
      return respond({ok:true,...data});
    }
    // Client-specific dashboard data is never resolved by a browser email
    // string or guessed reference; only the verified Firebase owner can read.
    // One authenticated round trip for the full mobile dashboard: no flash
    // from stale approval data while documents and chat are loaded separately.
    const dashboardRoute=url.pathname.match(new RegExp("/applications/([0-9a-f-]{36})/dashboard$","i"));
    if(dashboardRoute && req.method==="GET"){
      const id=dashboardRoute[1];
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        return respond({ok:false,error:"Invalid application ID"},400);
      const {data:app,error:appError}=await db.from("tfc_applications")
        .select("id,application_ref,client_uid,client_name,client_email,business_name,phone,requested_amount,status,application_data,created_at,updated_at")
        .eq("id",id).maybeSingle();
      if(appError)throw appError;
      if(!app)return respond({ok:false,error:"Application not found"},404);
      if(app.client_uid!==user.uid)return respond({ok:false,error:"Application access denied"},403);
      const [docs,msgs]=await Promise.all([
        db.from("tfc_documents").select("id,original_name,document_label,category,created_at")
          .eq("application_id",id).order("created_at",{ascending:false}).limit(200),
        db.from("tfc_messages").select("id,sender_role,body,idempotency_key,created_at")
          .eq("application_id",id).order("created_at",{ascending:true}).limit(200)
      ]);
      if(docs.error||msgs.error)throw docs.error||msgs.error;
      const documents=docs.data||[];
      return respond({ok:true,application:app,
        statements_count:documents.filter(x=>x.category==="Bank Statements").length,
        signature_confirmed:documents.some(x=>x.category==="Signed Applications"),
        documents:documents.filter(x=>x.category!=="Signed Applications"),
        messages:msgs.data||[]});
    }
    const clientDetail=url.pathname.match(new RegExp("/applications/([0-9a-f-]{36})/client-detail$","i"));
    if(clientDetail && req.method==="GET"){
      const {data:app,error}=await db.from("tfc_applications")
        .select("id,application_ref,client_uid,client_name,client_email,business_name,phone,requested_amount,status,application_data,created_at,updated_at")
        .eq("id",clientDetail[1]).maybeSingle();
      if(error)throw error;
      if(!app)return respond({ok:false,error:"Application not found"},404);
      if(app.client_uid!==user.uid)return respond({ok:false,error:"Application access denied"},403);
      const {count:documentsCount,error:countError}=await db.from("tfc_documents")
        .select("id",{count:"exact",head:true}).eq("application_id",app.id);
      if(countError)throw countError;
      return respond({ok:true,application:app,documents_count:documentsCount||0});
    }
    const decisionRoute=url.pathname.match(new RegExp("/applications/([0-9a-f-]{36})/decision$","i"));
    if(decisionRoute && req.method==="POST"){
      if(!user.emailVerified)return respond({ok:false,error:"Email verification required"},403);
      const raw=await req.text();
      if(raw.length>6000)return respond({ok:false,error:"Request too large"},413);
      let v:Record<string,unknown>;
      try{v=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
      if(typeof v.decision!=="string"||typeof v.idempotency_key!=="string"||
         !/^[A-Za-z0-9:_-]{8,128}$/.test(v.idempotency_key))
        return respond({ok:false,error:"Invalid client decision"},400);
      const {data:result,error}=await db.rpc("tfc_staging_client_decision",{
        p_application_id:decisionRoute[1],p_client_uid:user.uid,
        p_decision:v.decision,p_note:typeof v.note==="string"?v.note:"",
        p_idempotency_key:v.idempotency_key
      });
      if(error){if(error.code==="22023")return respond({ok:false,error:"Invalid decision"},400);throw error;}
      if(!result?.ok)return respond({ok:false,error:result?.reason||"Decision rejected"},
        result?.reason==="forbidden"?403:404);
      return respond({ok:true,...result,email_sent:false},result.duplicate?200:201);
    }
    const readNotification=url.pathname.match(new RegExp("/notifications/([0-9a-f-]{36})/read$","i"));
    if(readNotification && req.method==="POST"){
      const id=readNotification[1];
      const {data,error}=await db.from("tfc_notifications")
        .update({is_read:true,read_at:new Date().toISOString()}).eq("id",id)
        .eq("recipient_uid",user.uid).select("id").maybeSingle();
      if(error)throw error;
      if(!data)return respond({ok:false,error:"Notification not found"},404);
      return respond({ok:true,notification_id:id});
    }
    // Complete client/admin form persistence. The caller's Firebase UID is
    // verified above; every mutation is owned and auditable in Postgres.
    const formRoute=url.pathname.match(new RegExp("/applications/([0-9a-f-]{36})/(client-form|admin-update)$","i"));
    if(formRoute && (req.method==="PATCH"||req.method==="POST")){
      const id=formRoute[1],kind=formRoute[2];
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        return respond({ok:false,error:"Invalid application ID"},400);
      if(!user.emailVerified)return respond({ok:false,error:"Email verification required"},403);
      if(kind==="admin-update"&&!admin)return respond({ok:false,error:"Administrator access required"},403);
      const raw=await req.text();
      if(raw.length>30000)return respond({ok:false,error:"Update too large"},413);
      let v:Record<string,unknown>;
      try{v=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
      if(!v.fields||typeof v.fields!=="object"||Array.isArray(v.fields))
        return respond({ok:false,error:"Update fields required"},400);
      let response;
      if(kind==="admin-update"){
        const sendEmail=v.send_email===true;
        if(sendEmail && (typeof v.idempotency_key!=="string"||
          !/^[A-Za-z0-9:_-]{8,128}$/.test(v.idempotency_key)))
          return respond({ok:false,error:"Unique email event ID required"},400);
        if(typeof v.expected_updated_at!=="string")
          return respond({ok:false,error:"Application version required"},400);
        const {data,error}=await db.rpc("tfc_staging_save_admin_client_update",{
          p_application_id:id,p_admin_uid:user.uid,
          p_expected_updated_at:v.expected_updated_at,
          p_fields:v.fields,p_send_email:sendEmail,
          p_email_event_key:sendEmail?v.idempotency_key:null
        });
        if(error){if(error.code==="22023")return respond({ok:false,error:"Invalid update fields"},400);throw error;}
        response=data;
      }else{
        const {data,error}=await db.rpc("tfc_staging_save_client_form",{
          p_application_id:id,p_client_uid:user.uid,
          p_fields:v.fields,p_expected_updated_at:v.expected_updated_at||null
        });
        if(error){if(error.code==="22023")return respond({ok:false,error:"Invalid client form fields"},400);throw error;}
        response=data;
      }
      if(!response?.ok)return respond({ok:false,error:response?.reason||"Update rejected",
        current_updated_at:response?.current_updated_at||null},
        response?.reason==="conflict"?409:response?.reason==="forbidden"?403:404);
      return respond({ok:true,...response,email_sent:false});
    }
    // Signed PDF receipt API: the original client jsPDF generator remains unchanged.
    // Uploads are private, bound to a verified Firebase client UID and an
    // application, and confirmed only after server-side PDF integrity checks.
    const signRoute=url.pathname.match(new RegExp("/applications/([0-9a-f-]{36})/signed(?:/(intent|complete))?$","i"));
    if(signRoute){
      const appId=signRoute[1],operation=signRoute[2]||"list";
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(appId))
        return respond({ok:false,error:"Invalid application ID"},400);
      const {data:app,error:appError}=await db.from("tfc_applications")
        .select("id,client_uid,client_folder_path,application_ref").eq("id",appId).maybeSingle();
      if(appError)throw appError;
      if(!app)return respond({ok:false,error:"Application not found"},404);
      if(!admin&&app.client_uid!==user.uid)return respond({ok:false,error:"Application access denied"},403);
      if(req.method==="GET" && operation==="list"){
        const {data:docs,error}=await db.from("tfc_documents")
          .select("id,original_name,document_label,size_bytes,created_at")
          .eq("application_id",appId).eq("category","Signed Applications")
          .order("created_at",{ascending:false}).limit(50);
        if(error)throw error;
        return respond({ok:true,signed_applications:docs||[]});
      }
      if(req.method==="POST" && (operation==="intent"||operation==="complete")){
        if(admin||app.client_uid!==user.uid)
          return respond({ok:false,error:"Only the client may sign their application"},403);
        if(!user.emailVerified)return respond({ok:false,error:"Email verification required"},403);
        const raw=await req.text();
        if(raw.length>6000)return respond({ok:false,error:"Request too large"},413);
        let v:Record<string,unknown>;
        try{v=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
        if(operation==="intent"){
          const docId=typeof v.document_id==="string"?v.document_id.trim():"";
          const signer=typeof v.signer_name==="string"?v.signer_name.trim():"";
          const method=v.signature_method,consent=v.consent_accepted;
          const version=typeof v.consent_version==="string"?v.consent_version.trim():"";
          const bytes=Number(v.size_bytes);
          if(!/^[A-Za-z0-9_-]{12,160}$/.test(docId)||signer.length<2||signer.length>200||
             !["typed","drawn"].includes(String(method))||consent!==true||
             version.length<2||version.length>64||
             !Number.isSafeInteger(bytes)||bytes<1024||bytes>26214400)
            return respond({ok:false,error:"Invalid signed document or consent evidence"},400);
          const {data:previous,error:prevErr}=await db.from("tfc_signature_upload_intents")
            .select("id,completed_at,signed_document_id,storage_path")
            .eq("application_id",appId).eq("document_id",docId).maybeSingle();
          if(prevErr)throw prevErr;
          if(previous){
            if(previous.completed_at)return respond({ok:true,already_submitted:true,document_id:previous.signed_document_id});
            return respond({ok:false,error:"A signed PDF submission with this document ID is already pending. Check its status before retrying."},409);
          }
          const storagePath=app.client_folder_path+"/Signed Applications/"+crypto.randomUUID()+".pdf";
          const {data:intent,error:intentErr}=await db.from("tfc_signature_upload_intents")
            .insert({application_id:appId,signer_uid:user.uid,
              document_id:docId,storage_path:storagePath,
              signed_name:docId+".pdf",signer_name:signer,
              signature_method:method,consent_accepted:true,consent_version:version,
              declared_size:bytes}).select("id").single();
          if(intentErr){
            if(intentErr.code==="23505")return respond({ok:false,error:"Signing request already exists"},409);
            throw intentErr;
          }
          const {data:signed,error:signErr}=await db.storage.from("tfc-signed-applications")
            .createSignedUploadUrl(storagePath,{upsert:false});
          if(signErr)throw signErr;
          return respond({ok:true,intent_id:intent.id,signed_url:signed.signedUrl,
            expires_in_minutes:30,already_submitted:false},201);
        }
        if(typeof v.intent_id!=="string"||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.intent_id))
          return respond({ok:false,error:"Invalid signing request"},400);
        const {data:intent,error:intentErr}=await db.from("tfc_signature_upload_intents")
          .select("*").eq("id",v.intent_id).eq("application_id",appId)
          .eq("signer_uid",user.uid).maybeSingle();
        if(intentErr)throw intentErr;
        if(!intent)return respond({ok:false,error:"Signing request not found"},404);
        if(intent.completed_at)return respond({ok:true,already_submitted:true,
          document_id:intent.signed_document_id,signature_event_id:intent.signature_event_id});
        if(new Date(intent.expires_at).getTime()<Date.now())
          return respond({ok:false,error:"Signing request expired"},410);
        const {data:blob,error:downloadError}=await db.storage.from("tfc-signed-applications")
          .download(intent.storage_path);
        if(downloadError||!blob)return respond({ok:false,error:"Signed PDF upload not found"},409);
        const binary=new Uint8Array(await blob.arrayBuffer());
        if(binary.length!==Number(intent.declared_size) || binary.length>26214400 ||
           binary.length<1024 ||
           new TextDecoder().decode(binary.slice(0,5))!=="%PDF-")
          return respond({ok:false,error:"Signed PDF failed file validation"},409);
        const bytesHash=new Uint8Array(await crypto.subtle.digest("SHA-256",binary));
        const sha256=[...bytesHash].map(x=>x.toString(16).padStart(2,"0")).join("");
        const evidence={
          server_identity_verified:true,client_firebase_uid:user.uid,
          server_authenticated_email:user.email,
          // IP address is derived from the edge request, never from user input.
          request_ip:req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()?.slice(0,64)||null,
          request_user_agent:req.headers.get("user-agent")?.slice(0,512)||null
        };
        const {data:receipt,error:receiptErr}=await db.rpc("tfc_finalize_signature_receipt",{
          p_intent_id:intent.id,p_signer_uid:user.uid,p_sha256:sha256,p_server_evidence:evidence
        });
        if(receiptErr)throw receiptErr;
        if(!receipt?.ok)return respond({ok:false,error:receipt?.reason||"Unable to finalize"},409);
        return respond({ok:true,already_submitted:receipt.duplicate,
          document_id:receipt.document_id,signature_event_id:receipt.signature_event_id,
          pdf_sha256:sha256,email_sent:false});
      }
      return respond({ok:false,error:"Unsupported signing operation"},405);
    }
    const signedDownload=url.pathname.match(new RegExp("/signed-documents/([0-9a-f-]{36})/download$","i"));
    if(signedDownload && req.method==="GET"){
      const {data:doc,error:docErr}=await db.from("tfc_documents")
        .select("id,application_id,storage_path,original_name,category")
        .eq("id",signedDownload[1]).maybeSingle();
      if(docErr)throw docErr;
      if(!doc||doc.category!=="Signed Applications")
        return respond({ok:false,error:"Signed document not found"},404);
      const {data:app,error:appErr}=await db.from("tfc_applications")
        .select("client_uid").eq("id",doc.application_id).single();
      if(appErr)throw appErr;
      if(!admin && app.client_uid!==user.uid)
        return respond({ok:false,error:"Document access denied"},403);
      const {data:link,error:linkErr}=await db.storage.from("tfc-signed-applications")
        .createSignedUrl(doc.storage_path,60,{download:doc.original_name});
      if(linkErr)throw linkErr;
      return respond({ok:true,signed_url:link.signedUrl,expires_in_seconds:60});
    }
    // Server-gated upload intents for PRIVATE Supabase Storage. No browser
    // storage table privileges; all access is bound to the Firebase UID.
    const docRoute=url.pathname.match(new RegExp("/applications/([0-9a-f-]{36})/documents(?:/(intent|complete))?$","i"));
    if(docRoute) {
      const appId=docRoute[1],operation=docRoute[2]||"list";
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(appId))
        return respond({ok:false,error:"Invalid application ID"},400);
      const {data:app,error:appError}=await db.from("tfc_applications")
        .select("id,client_uid,client_folder_path,application_ref").eq("id",appId).maybeSingle();
      if(appError)throw appError;
      if(!app)return respond({ok:false,error:"Application not found"},404);
      if(!admin && app.client_uid!==user.uid)return respond({ok:false,error:"Application access denied"},403);
      if(req.method==="GET" && operation==="list"){
        const {data,error}=await db.from("tfc_documents")
          .select("id,category,original_name,document_label,document_note,uploaded_by_uid,mime_type,size_bytes,created_at")
          .eq("application_id",appId).order("created_at",{ascending:false}).limit(200);
        if(error)throw error;
        const documents=admin?(data||[]):(data||[]).map(d=>({
          id:d.id,category:d.category,original_name:d.original_name,
          document_label:d.document_label,document_note:d.document_note,
          mime_type:d.mime_type,size_bytes:d.size_bytes,created_at:d.created_at
        }));
        return respond({ok:true,documents,bucket_private:true,shared_application_folders:true});
      }
      if(req.method==="POST" && (operation==="intent"||operation==="complete")){
        if(!user.emailVerified)return respond({ok:false,error:"Email verification required"},403);
        const raw=await req.text();
        if(raw.length>2048)return respond({ok:false,error:"Request too large"},413);
        let v:Record<string,unknown>;
        try{v=JSON.parse(raw);}catch{return respond({ok:false,error:"Invalid JSON"},400);}
        if(operation==="intent"){
          const file=typeof v.name==="string"?v.name.trim():"";
          const category=typeof v.category==="string"?v.category.trim():"";
          const mime=typeof v.mime_type==="string"?v.mime_type.trim().toLowerCase():"";
          const size=Number(v.size_bytes);
          const docLabel=typeof v.document_label==="string"?v.document_label.trim():"";
          const docNote=typeof v.document_note==="string"?v.document_note.trim():"";
          const categories=new Set(["Bank Statements","Identification","Business Registration","Financial Statements",
            "Tax Documents","Property Documents","Applications","Other Documents"]);
          const extensions=new Map([["application/pdf",".pdf"],["image/jpeg",".jpg"],["image/png",".png"],
            ["image/heic",".heic"],["image/heif",".heif"],
            ["application/vnd.openxmlformats-officedocument.wordprocessingml.document",".docx"],
            ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",".xlsx"]]);
          if(!categories.has(category)||!extensions.has(mime)||file.length<1||file.length>240 || docLabel.length<2 || docLabel.length>120 || docNote.length>500
             || !Number.isSafeInteger(size)||size<1||size>26214400)
            return respond({ok:false,error:"Invalid upload metadata"},400);
          const path=app.client_folder_path+"/"+category+"/"+crypto.randomUUID()+extensions.get(mime);
          const {data:intent,error:intentErr}=await db.from("tfc_upload_intents")
            .insert({application_id:appId,created_by_uid:user.uid,storage_path:path,
              category,original_name:file,document_label:docLabel,document_note:docNote,mime_type:mime,declared_size:size})
            .select("id").single();
          if(intentErr)throw intentErr;
          const {data:signed,error:signErr}=await db.storage.from("tfc-client-documents")
            .createSignedUploadUrl(path,{upsert:false});
          if(signErr)throw signErr;
          return respond({ok:true,intent_id:intent.id,path,token:signed.token,
            signed_url:signed.signedUrl,expires_in_minutes:30},201);
        }
        if(typeof v.intent_id!=="string"||
           !/^[0-9a-f-]{36}$/i.test(v.intent_id))
          return respond({ok:false,error:"Invalid upload intent"},400);
        const {data:intent,error:intentErr}=await db.from("tfc_upload_intents")
          .select("*").eq("id",v.intent_id).eq("application_id",appId)
          .eq("created_by_uid",user.uid).maybeSingle();
        if(intentErr)throw intentErr;
        if(!intent)return respond({ok:false,error:"Upload intent not found"},404);
        if(intent.completed_at){
          const {data:existing}=await db.from("tfc_documents")
            .select("id").eq("storage_path",intent.storage_path).maybeSingle();
          return respond({ok:true,document_id:existing?.id||null,already_completed:true});
        }
        if(new Date(intent.expires_at).getTime()<Date.now())
          return respond({ok:false,error:"Upload intent expired"},410);
        const {data:meta,error:metaError}=await db.storage.from("tfc-client-documents")
          .info(intent.storage_path);
        if(metaError||!meta)return respond({ok:false,error:"Uploaded file not found"},409);
        const size=Number(meta.size);
        if(!Number.isSafeInteger(size)||size<1||size>intent.declared_size||size>26214400)
          return respond({ok:false,error:"Stored file size does not match allowed size"},409);
        if(String(meta.contentType||"").split(";")[0].toLowerCase()!==intent.mime_type)
          return respond({ok:false,error:"Stored content type does not match upload request"},409);
        const {data:doc,error:docError}=await db.from("tfc_documents")
          .insert({application_id:appId,category:intent.category,storage_path:intent.storage_path,
            original_name:intent.original_name,document_label:intent.document_label,document_note:intent.document_note,mime_type:intent.mime_type,
            size_bytes:size,uploaded_by_uid:user.uid}).select("id").single();
        if(docError){
          if(docError.code!=="23505")throw docError;
          const {data:existing}=await db.from("tfc_documents")
            .select("id").eq("storage_path",intent.storage_path).single();
          if(!existing)return respond({ok:false,error:"Unable to reconcile upload"},500);
          await db.from("tfc_upload_intents").update({completed_at:new Date().toISOString()}).eq("id",intent.id);
          return respond({ok:true,document_id:existing.id,already_completed:true});
        }
        await db.from("tfc_upload_intents").update({completed_at:new Date().toISOString()}).eq("id",intent.id);
        return respond({ok:true,document_id:doc.id,already_completed:false,email_sent:false},201);
      }
      return respond({ok:false,error:"Unsupported document operation"},405);
    }
    const signedDoc=url.pathname.match(new RegExp("/documents/([0-9a-f-]{36})/download$", "i"));
    if(signedDoc && req.method==="GET") {
      const {data:doc,error:docErr}=await db.from("tfc_documents")
        .select("id,application_id,storage_path,original_name,category").eq("id",signedDoc[1]).maybeSingle();
      if(docErr)throw docErr;
      if(!doc)return respond({ok:false,error:"Document not found"},404);
      const {data:app,error:appErr}=await db.from("tfc_applications")
        .select("client_uid").eq("id",doc.application_id).single();
      if(appErr)throw appErr;
      if(!admin&&app.client_uid!==user.uid)return respond({ok:false,error:"Document access denied"},403);
      const bucket=doc.category==="Signed Applications"?
        "tfc-signed-applications":"tfc-client-documents";
      const {data:signed,error:signErr}=await db.storage.from(bucket)
        .createSignedUrl(doc.storage_path,60,{download:doc.original_name});
      if(signErr)throw signErr;
      return respond({ok:true,signed_url:signed.signedUrl,expires_in_seconds:60});
    }
    // Optional outbound email dispatcher. Deliberately fail-closed until the
    // verified sending domain, provider key and explicit enable flag exist as
    // Supabase server secrets. Never sends staging_only=true email records.
    if(url.pathname.endsWith("/admin/email/dispatch") && req.method==="POST"){
      if(!admin)return respond({ok:false,error:"Administrator access required"},403);
      const key=Deno.env.get("RESEND_API_KEY")||"";
      const from=Deno.env.get("TFC_EMAIL_FROM")||"";
      const enabled=Deno.env.get("TFC_EMAIL_ENABLED")==="true";
      if(!enabled||!key||from.toLowerCase()!=="info@torontofinancecompany.com")
        return respond({ok:false,error:"Verified transactional email provider not configured; no emails sent",email_sent:false},503);
      const result={claimed:0,accepted:0,failed:0};
      for(let i=0;i<5;i++){
        const {data:job,error:claimErr}=await db.rpc("tfc_claim_next_email_for_dispatch");
        if(claimErr)throw claimErr;
        if(!job)break;
        result.claimed++;
        const v=job.template_data||{};
        let subject="",body="";
        let attachments: Array<{filename:string;content:string}>|undefined;
        if(job.template_key==="lender_document_package"){
          const submissionId=v.submission_id;
          const {data:submission,error:subErr}=await db.from("tfc_lender_submissions")
            .select("id,application_id,selected_document_ids")
            .eq("id",submissionId).eq("application_id",job.application_id).maybeSingle();
          if(subErr||!submission)throw new Error("Lender submission missing");
          const ids=submission.selected_document_ids||[];
          if(!Array.isArray(ids)||ids.length<1||ids.length>12)
            throw new Error("Invalid lender document selection");
          const {data:docs,error:docsErr}=await db.from("tfc_documents")
            .select("id,application_id,category,storage_path,original_name,size_bytes")
            .eq("application_id",submission.application_id).in("id",ids);
          if(docsErr||!docs||docs.length!==ids.length)
            throw new Error("A selected lender attachment is missing");
          const lookup=new Map(docs.map(d=>[d.id,d]));
          let total=0;attachments=[];
          for(const [index,docId] of ids.entries()){
            const file=lookup.get(docId);
            if(!file)throw new Error("Lender package has an unavailable attachment");
            const bucket=file.category==="Signed Applications"?
              "tfc-signed-applications":"tfc-client-documents";
            const {data:blob,error:fileErr}=await db.storage.from(bucket).download(file.storage_path);
            if(fileErr||!blob)throw new Error("Selected lender attachment could not be downloaded");
            const bytes=new Uint8Array(await blob.arrayBuffer());
            total+=bytes.length;
            if(bytes.length===0||total>15000000)
              throw new Error("Lender attachment package is too large");
            // 16,383 bytes is divisible by three; all blocks except the
            // last encode without padding, yielding one valid base64 stream.
            let base64="";
            for(let i=0;i<bytes.length;i+=16383)
              base64+=btoa(String.fromCharCode(...bytes.subarray(i,i+16383)));
            const name=String(file.original_name||"document").replace(/[\\/\\\\]/g,"_").slice(0,160);
            attachments.push({filename:String(index+1).padStart(2,"0")+"-"+name,
              content:base64});
          }
        }
        switch(job.template_key){
          case "admin_new_application":
            subject="New TFC application: "+String(v.application_ref||"");
            body="A new business financing application was submitted.\nBusiness: "+
              String(v.business||"Not provided")+"\nClient: "+String(v.client_name||"")+"\nOpen your secure Toronto Finance Company admin portal for details.";
            break;
          case "client_status_update":
            subject="Toronto Finance Company — Application update";
            body="Your application has been updated.\nStatus: "+String(v.new_status||"")+
              "\n\n"+String(v.message||"").slice(0,6000)+
              "\n\nSign in to your TFC client dashboard for the latest information.";
            break;
          case "client_new_message":
            subject="New message from Toronto Finance Company";
            body="You have received a new message regarding your financing application.\n\n"+
              String(v.body||"").slice(0,6000)+
              "\n\nLog in to the secure TFC client dashboard.";
            break;
          case "admin_new_message":
            subject="New client message — Toronto Finance Company";
            body="A client has sent a message through the TFC portal.\n\n"+
              String(v.body||"").slice(0,6000)+
              "\n\nSign in to the TFC Admin Portal to reply.";
            break;
          case "admin_client_decision":
            subject="Client financing response — "+String(v.application_ref||"");
            body="A client has responded to their financing offer.\nDecision: "+
              String(v.decision||"")+"\n\n"+String(v.note||"").slice(0,5000)+
              "\n\nOpen the TFC Admin Portal for the client's current file.";
            break;
          case "admin_signed_application":
            subject="Signed application received: "+String(v.application_ref||"");
            body="A client has signed and submitted a financing application.\n"+
              "Reference: "+String(v.application_ref||"")+
              "\nSign in to the TFC Admin Portal and open Signed Applications to review the immutable PDF.";
            break;
          case "lender_document_package":
            subject="TFC Financing Submission — "+String(v.application_ref||"");
            body="Please find attached the selected financing documents for your review.\n"+
              "Application reference: "+String(v.application_ref||"")+
              "\nDocuments attached: "+String(attachments?.length||0)+
              "\n\nToronto Finance Company";
            break;
          default:
            await db.from("tfc_email_outbox").update({status:"failed",
              last_error:"Unsupported email template",next_attempt_at:new Date(Date.now()+86400000).toISOString()})
              .eq("id",job.id).eq("status","processing");
            result.failed++;
            continue;
        }
        try{
          const provider=await fetch("https://api.resend.com/emails",{
            method:"POST",headers:{"Content-Type":"application/json",
              "Authorization":"Bearer "+key,
              "Idempotency-Key":String(job.event_key).slice(0,256)},
            body:JSON.stringify({from:"Toronto Finance Company <"+from+">",
              to:[job.recipient_email],subject,text:body,attachments})
          });
          const providerData=await provider.json().catch(()=>({}));
          if(provider.ok && typeof providerData.id==="string"){
            const {error:saveErr}=await db.from("tfc_email_outbox").update({
              status:"accepted",provider_message_id:providerData.id,
              last_error:null,updated_at:new Date().toISOString()})
              .eq("id",job.id).eq("status","processing");
            if(saveErr)throw saveErr;
            if(job.template_key==="lender_document_package"){
              await db.from("tfc_lender_submissions")
                .update({submission_status:"accepted",external_message_id:providerData.id})
                .eq("id",v.submission_id).eq("application_id",job.application_id);
            }
            result.accepted++;
          }else{
            const detail="Provider HTTP "+provider.status;
            await db.from("tfc_email_outbox").update({
              status:"failed",last_error:detail,
              next_attempt_at:new Date(Date.now()+60000).toISOString()})
              .eq("id",job.id).eq("status","processing");
            result.failed++;
          }
        }catch(e){
          console.error("TFC mail dispatch failed",e instanceof Error?e.message:"unknown");
          await db.from("tfc_email_outbox").update({
            status:"failed",last_error:"Provider dispatch failure",
            next_attempt_at:new Date(Date.now()+60000).toISOString()})
            .eq("id",job.id).eq("status","processing");
          result.failed++;
        }
      }
      return respond({ok:true,...result,
        note:"Accepted means delivery provider accepted the email, not confirmed inbox delivery"});
    }
    if (req.method === "POST" && url.pathname.endsWith("/profile")) {
      if (!user.emailVerified) return respond({ok:false,error:"Email verification required"},403);
      const {data: existing,error:readError} = await db.from("tfc_profiles").select("firebase_uid").eq("firebase_uid",user.uid).maybeSingle();
      if (readError) throw readError;
      if (!existing) {
        const {error} = await db.from("tfc_profiles").insert({firebase_uid:user.uid,email:user.email});
        if (error && error.code !== "23505") throw error;
      }
      return respond({ok:true,uid:user.uid});
    }
    if (req.method === "GET" && url.pathname.endsWith("/applications")) {
      const query = db.from("tfc_applications")
        .select("id,application_ref,client_name,business_name,phone,requested_amount,status,created_at")
        .order("created_at",{ascending:false}).limit(100);
      const {data,error} = admin ? await query : await query.eq("client_uid",user.uid);
      if (error) throw error;
      return respond({ok:true,applications:data});
    }
    if (req.method === "POST" && url.pathname.endsWith("/applications")) {
      if (!user.emailVerified) return respond({ok:false,error:"Email verification required"},403);
      const raw = await req.text();
      if (raw.length > 16000) return respond({ok:false,error:"Request too large"},413);
      let value: Record<string,unknown>;
      try {value=JSON.parse(raw);} catch {return respond({ok:false,error:"Invalid JSON"},400);}
      if (!validAppRef(value.application_ref)) return respond({ok:false,error:"Invalid application reference"},400);
      const clientName = String(value.client_name || "").trim().slice(0,200);
      const businessName = String(value.business_name || "").trim().slice(0,300);
      if (clientName.length < 2) return respond({ok:false,error:"Client name required"},400);
      const amount = value.requested_amount === undefined ? null : Number(value.requested_amount);
      if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > 100000000)) {
        return respond({ok:false,error:"Invalid requested amount"},400);
      }
      const {data:profile,error:profileError}=await db.from("tfc_profiles")
        .select("firebase_uid").eq("firebase_uid",user.uid).maybeSingle();
      if(profileError) throw profileError;
      if(!profile) return respond({ok:false,error:"Profile enrollment required"},409);
      // Browser UUID is an idempotency key, not the displayed application ID.
      const submissionKey=String(value.application_ref);
      const {data:existing,error:existingError}=await db.from("tfc_applications")
        .select("id,application_ref").eq("client_uid",user.uid)
        .eq("client_submission_key",submissionKey).maybeSingle();
      if(existingError) throw existingError;
      if(existing)return respond({ok:true,application_id:existing.id,
        application_ref:existing.application_ref,created:false});
      const {data,error} = await db.from("tfc_applications")
        .insert({client_uid:user.uid,client_name:clientName,
          client_email:user.email,business_name:businessName||null,requested_amount:amount,
          client_submission_key:submissionKey})
        .select("id,application_ref,client_folder_path").single();
      if(error) {
        if(error.code==="23505"){
          const {data:recovered}=await db.from("tfc_applications")
            .select("id,application_ref").eq("client_uid",user.uid)
            .eq("client_submission_key",submissionKey).maybeSingle();
          if(recovered)return respond({ok:true,application_id:recovered.id,
            application_ref:recovered.application_ref,created:false});
          return respond({ok:false,error:"Retry request"},409);
        }
        throw error;
      }
      const folderReady=await initializeClientFolders(db,data.client_folder_path);
      return respond({ok:true,application_id:data.id,
        application_ref:data.application_ref,client_folder:data.client_folder_path,
        folders_initialized:folderReady,created:true,email_sent:false},201);
    }
    return respond({ok:false,error:"Unknown route"},404);
  } catch(error) {
    console.error("TFC staging backend operation failed",error instanceof Error ? error.message : "Unknown");
    return respond({ok:false,error:"Internal backend error"},500);
  }
});
