import {createClient} from "npm:@supabase/supabase-js@2.49.10";
import nodemailer from "npm:nodemailer@9.0.0";
const website="https://torontofinancecompany.com";
const inbox="info@torontofinancecompany.com";
const trustedOrigins=new Set([website,"https://www.torontofinancecompany.com"]);
const textEncoder=new TextEncoder();
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",textEncoder.encode(v))),x=>x.toString(16).padStart(2,"0")).join("");
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
const esc=(x:unknown)=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const validEmail=(x:string)=>x.length<=254&&/^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/.test(x);
const ready=()=>Deno.env.get("TFC_EMAIL_ENABLED")==="true"&&String(Deno.env.get("TFC_SMTP_USER")).toLowerCase()===inbox&&!!Deno.env.get("TFC_SMTP_PASSWORD");
const confirmedMessage="If this address is eligible, a confirmation email will be sent. Please check your inbox and spam folder.";
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")||"";
 const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Origin":trustedOrigins.has(origin)?origin:website,"Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"GET,POST,OPTIONS"};
 const out=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers});
 if(origin&&!trustedOrigins.has(origin))return out({ok:false,error:"Origin not permitted"},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 const path=new URL(req.url).pathname.split("/").filter(Boolean).pop();
 try{
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(url!=="https://rhevzapnzfceecfwvicp.supabase.co"||!key)return out({ok:false,error:"Newsletter service unavailable"},503);
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:settings,error:configErr}=await db.from("tfc_newsletter_settings").select("legal_name,mailing_address,enabled").eq("id",true).single();
  if(configErr)throw Error("Settings unavailable");
  const legalName=String(settings.legal_name||"").trim(),address=String(settings.mailing_address||"").trim();
  const enabled=!!settings.enabled&&legalName.length>=3&&address.length>=10;
  const legacyConsent="I agree to receive email newsletters, financing offers and business updates from Toronto Finance Company ("+legalName+"). I may withdraw my consent at any time by contacting "+inbox+". Mailing address: "+address+".";
  const consent="I agree to receive newsletters, financing offers and updates by email from Toronto Finance Company ("+legalName+"). Unsubscribe anytime.\n"+inbox+" · "+address+".";
  const consentVersion="tfc-email-"+await hash(consent);
  if(req.method==="GET"&&path==="config"){
   return out(enabled&&ready()?{ok:true,enabled:true,legal_name:legalName,mailing_address:address,consent,version:consentVersion,contact:inbox}:{ok:true,enabled:false});
  }
  if(req.method!=="POST"||!trustedOrigins.has(origin)||!(req.headers.get("content-type")||"").startsWith("application/json"))return out({ok:false,error:"Request not permitted"},403);
  if(Number(req.headers.get("content-length")||0)>4000)return out({ok:false,error:"Request too large"},413);
  const raw=await req.text();if(raw.length>4000)return out({ok:false,error:"Request too large"},413);
  let body:any;try{body=JSON.parse(raw)}catch{return out({ok:false,error:"Invalid request"},400)}
  if(!body||typeof body!=="object")return out({ok:false,error:"Invalid request"},400);
  if(path==="confirm"){
   if(typeof body.token!=="string"||!/^[a-f0-9]{64}$/.test(body.token))return out({ok:false,error:"This confirmation link is invalid or expired."},400);
   const {data,error}=await db.rpc("tfc_newsletter_confirm_request",{p_hash:await hash(body.token)});
   if(error)throw error;
   if(data==="confirmed")return out({ok:true,message:"You're subscribed. Thank you for confirming your email."});
   if(data==="suppressed")return out({ok:false,error:"This address is not currently eligible. Contact "+inbox+" for assistance."},409);
   return out({ok:false,error:"This confirmation link is invalid, expired or no longer available."},400);
  }
  if(path!=="subscribe")return out({ok:false,error:"Not found"},404);
  if(!enabled||!ready())return out({ok:false,error:"Newsletter subscriptions are not available yet."},503);
  if(body.website_field)return out({ok:true,message:confirmedMessage});
  const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
  const legacyVersion="tfc-email-"+await hash(legacyConsent);
  if(!validEmail(email)||body.consent!==true||![consentVersion,legacyVersion].includes(body.version))return out({ok:false,error:"Enter a valid email and confirm the displayed marketing consent."},400);
  const acceptedConsent=body.version===legacyVersion?legacyConsent:consent;
  const source=typeof body.source==="string"&&["/","/index.html","/about.html","/experience.html","/privacy.html","/terms.html","/eligibility.html","/apply/","/apply.html","/apply/index.html","/newsletter-confirm.html"].includes(body.source)?body.source:"website";
  const rawToken=token();
  const {data:requestId,error:claimError}=await db.rpc("tfc_newsletter_claim_request",{p_email:email,p_hash:await hash(rawToken),p_consent:acceptedConsent,p_version:body.version,p_source:source});
  if(claimError)throw claimError;
  if(!requestId)return out({ok:true,message:confirmedMessage});
  const link=website+"/newsletter-confirm.html#"+rawToken;
  const unsubscribeToken=token();
  const {error:unsubscribeError}=await db.from("tfc_marketing_unsubscribe_tokens").insert({token_hash:await hash(unsubscribeToken),request_id:requestId});
  if(unsubscribeError){await db.from("tfc_newsletter_signup_requests").update({status:"failed"}).eq("id",requestId);throw unsubscribeError;}
  const unsubscribeLink=website+"/newsletter-unsubscribe.html#"+unsubscribeToken;
  const oneClick="https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-marketing-unsubscribe?token="+unsubscribeToken;
  const transport=nodemailer.createTransport({host:"mail.privateemail.com",port:465,secure:true,auth:{user:inbox,pass:Deno.env.get("TFC_SMTP_PASSWORD")},requireTLS:true,tls:{servername:"mail.privateemail.com",minVersion:"TLSv1.2"},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000,disableFileAccess:true,disableUrlAccess:true});
  let accepted=false;
  try{
   const result=await transport.sendMail({from:'"Toronto Finance Company" <'+inbox+'>',replyTo:inbox,to:email,subject:"Confirm your newsletter subscription",headers:{"List-Unsubscribe":"<"+oneClick+">","List-Unsubscribe-Post":"List-Unsubscribe=One-Click"},text:"Please confirm the Toronto Finance Company newsletter subscription you requested: "+link+"\n\nThis link expires in 24 hours. If you did not request this, ignore this email. No subscription will be created.\n\nCancel / unsubscribe: "+unsubscribeLink+"\n\n"+legalName+"\n"+address+"\n"+inbox,html:'<div style="max-width:560px;margin:auto;padding:25px;background:#fbf7f0;font-family:Arial,sans-serif;color:#17130f"><div style="background:#17130f;color:white;padding:20px;text-align:center;font-family:Georgia,serif;font-size:21px">TORONTO FINANCE COMPANY</div><h2>Confirm your subscription</h2><p>You requested our newsletter. Confirm your email address to subscribe.</p><p style="text-align:center;margin:30px 0"><a style="display:inline-block;background:#b8893f;color:#17130f;font-weight:bold;padding:14px 18px;border-radius:6px;text-decoration:none" href="'+link+'">Confirm Subscription</a></p><p>This link expires in 24 hours. If you did not request this, ignore this email.</p><hr><p style="font-size:12px">'+esc(legalName)+'<br>'+esc(address)+'<br>'+inbox+'<br><a href="'+unsubscribeLink+'" style="color:#79561e">Cancel / unsubscribe</a></p></div>'});
   accepted=Array.isArray(result.accepted)&&result.accepted.some(x=>String(x).toLowerCase()===email);
  }catch{console.error("Newsletter confirmation delivery not verified");}finally{transport.close()}
  if(!accepted){
   await db.from("tfc_newsletter_signup_requests").update({status:"failed"}).eq("id",requestId).eq("status","pending");
   return out({ok:false,error:"Confirmation could not be sent. Please try again later."},503);
  }
  return out({ok:true,message:confirmedMessage});
 }catch{console.error("Newsletter request failed");return out({ok:false,error:"Newsletter service temporarily unavailable."},503)}
});