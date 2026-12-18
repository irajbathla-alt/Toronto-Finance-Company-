import {createRemoteJWKSet,jwtVerify} from "npm:jose@5.10.0";
import {createClient} from "npm:@supabase/supabase-js@2.49.10";
const project="toronto-finance-company-auth";
const jwks=createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const origins=new Set(["https://torontofinancecompany.com","https://www.torontofinancecompany.com","https://irajbathla-alt.github.io"]);
const inbox="info@torontofinancecompany.com";
const legacyConsent="I request Toronto Finance Company to review my financing inquiry and contact me about it. I acknowledge the Privacy Policy. This is not a marketing subscription.";
const inquiryConsentV2="I accept the Privacy Policy and consent to Toronto Finance Company reviewing my financing inquiry and contacting me.";
const fields=["tier","score","eligibility_status","eligibility_confidence","eligibility_model_version","top_lender_pathway","industry","time_in_business_months","monthly_deposits","requested_amount","estimated_credit","nsf_last_3_months","negative_balances","active_financing_facilities","monthly_financing_payments","deposit_trend","statement_months_available","debt_service_to_deposits_ratio","request_to_deposits_ratio","preliminary_capacity","request_within_preliminary_capacity","cash_flow_score","nsf_score","balance_score","debt_score","coverage_score","operating_history_score","credit_score_component","request_fit_score","strengths","risks","recommended_lenders","observed_comparable_lender","observed_comparable_low","observed_comparable_high","displayed_estimate_low","displayed_estimate_high","nsf_estimate_cap_applied","fallback_deposit_estimate"];
const clean=(v:unknown,max:number)=>typeof v==="string"?v.trim().slice(0,max):"";
const validEmail=(x:string)=>x.length<=254&&/^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/.test(x);
const uuid=(x:unknown)=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,"0")).join("");
async function admin(req:Request,db:any){
 const header=req.headers.get("authorization")||"";if(!header.startsWith("Bearer ")||header.length>10010)return null;
 try{const {payload}=await jwtVerify(header.slice(7),jwks,{issuer:"https://securetoken.google.com/"+project,audience:project,algorithms:["RS256"],clockTolerance:10});
 if(typeof payload.sub!=="string"||payload.email_verified!==true||String(payload.email).toLowerCase()!==inbox)return null;
 const {data,error}=await db.from("tfc_admin_access").select("firebase_uid").eq("firebase_uid",payload.sub).eq("email",inbox).eq("enabled",true).maybeSingle();return !error&&data?payload.sub:null;
 }catch{return null}
}
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")||"";
 const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Origin":origins.has(origin)?origin:"https://torontofinancecompany.com","Access-Control-Allow-Headers":"content-type,authorization","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
 const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
 if(origin&&!origins.has(origin))return out({ok:false,error:"Origin not permitted."},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 const u=new URL(req.url),path=u.pathname.split("/").filter(Boolean).pop();
 try{
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(url!=="https://rhevzapnzfceecfwvicp.supabase.co"||!key)return out({ok:false,error:"Eligibility service unavailable."},503);
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  if(path==="submit"&&req.method==="POST"){
   if(!origins.has(origin))return out({ok:false,error:"Origin not permitted."},403);
   if(!(req.headers.get("content-type")||"").startsWith("application/json"))return out({ok:false,error:"Invalid request."},400);
   if(Number(req.headers.get("content-length")||0)>20000)return out({ok:false,error:"Request too large."},413);
   const raw=await req.text();if(raw.length>20000)return out({ok:false,error:"Request too large."},413);
   let b:any;try{b=JSON.parse(raw)}catch{return out({ok:false,error:"Invalid request."},400)}
   if(!b||!uuid(b.id)||b.consent!==true||!b.data||typeof b.data!=="object")return out({ok:false,error:"Financing inquiry consent and a valid request are required."},400);
   if(b.consent_version!==undefined&&b.consent_version!=="tfc-inquiry-v2")return out({ok:false,error:"Please refresh the form to review the current consent."},400);
   const consent=b.consent_version==="tfc-inquiry-v2"?inquiryConsentV2:legacyConsent;
   const data=b.data,business=clean(data.business,180),name=clean(data.name,160),email=clean(data.email,254).toLowerCase(),phone=clean(data.phone,60);
   if(!business||!name||!validEmail(email)||phone.replace(/\D/g,"").length<7)return out({ok:false,error:"Please enter valid contact and business details."},400);
   const assessment=Object.fromEntries(fields.map(f=>[f,clean(data[f],f==="strengths"||f==="risks"?1200:250)]));
   if(!assessment.industry||!assessment.eligibility_model_version||!assessment.requested_amount||!assessment.monthly_deposits)return out({ok:false,error:"Please complete the eligibility check first."},400);
   for(const f of ["time_in_business_months","monthly_deposits","requested_amount","monthly_financing_payments","statement_months_available","displayed_estimate_low","displayed_estimate_high"]){if(assessment[f]!==""&&(!Number.isFinite(Number(assessment[f]))||Number(assessment[f])<0))return out({ok:false,error:"Invalid assessment values."},400)}
   const fingerprint=await hash(JSON.stringify({business,name,email,phone,assessment,...(b.consent_version==="tfc-inquiry-v2"?{consent_version:b.consent_version}:{})}));
   const {data:result,error}=await db.rpc("tfc_record_eligibility",{p_id:b.id,p_business:business,p_name:name,p_email:email,p_phone:phone,p_assessment:assessment,p_hash:fingerprint,p_consent:consent});
   if(error)throw error;
   if(result==="rate_limited")return out({ok:false,error:"Too many recent inquiries. Please try again later."},429);
   if(result==="conflict")return out({ok:false,error:"This inquiry has changed. Please submit again.",code:"conflict"},409);
   if(result!=="created"&&result!=="duplicate")throw Error("Unexpected inquiry status");
   return out({ok:true,reference:b.id,duplicate:result==="duplicate"});
  }
  const uid=await admin(req,db);if(!uid)return out({ok:false,error:"Administrator access required."},401);
  if(req.method==="GET"&&(path==="summary"||path==="list")){
   const newQuery=db.from("tfc_eligibility_inquiries").select("id",{count:"exact",head:true}).eq("status","new");
   if(path==="summary"){const r=await newQuery;if(r.error)throw r.error;return out({ok:true,new_count:r.count??0})}
   const page=Math.max(0,Math.min(10000,Math.floor(Number(u.searchParams.get("page")||0))||0)),filter=u.searchParams.get("status")==="new"?"new":"all";
   let q=db.from("tfc_eligibility_inquiries").select("id,business_name,client_name,email,phone,assessment,status,created_at,reviewed_at",{count:"exact"}).order("created_at",{ascending:false}).order("id",{ascending:false}).range(page*40,page*40+39);
   if(filter==="new")q=q.eq("status","new");
   const [r,n]=await Promise.all([q,newQuery]);if(r.error||n.error)throw Error("List unavailable");
   return out({ok:true,rows:r.data,total:r.count??0,new_count:n.count??0,page});
  }
  if(path==="review"&&req.method==="POST"){
   const raw=await req.text();if(raw.length>1000)return out({ok:false,error:"Request too large"},413);
   let b:any;try{b=JSON.parse(raw)}catch{return out({ok:false,error:"Invalid request"},400)}
   if(!uuid(b?.id))return out({ok:false,error:"Invalid inquiry."},400);
   const {error}=await db.from("tfc_eligibility_inquiries").update({status:"reviewed",reviewed_at:new Date().toISOString(),reviewed_by:uid}).eq("id",b.id).eq("status","new");if(error)throw error;
   return out({ok:true});
  }
  return out({ok:false,error:"Not found."},404);
 }catch{console.error("Eligibility request failed");return out({ok:false,error:"Eligibility service temporarily unavailable."},503)}
});