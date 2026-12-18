import {createClient} from "npm:@supabase/supabase-js@2.49.10";
const origins=new Set(["https://torontofinancecompany.com","https://www.torontofinancecompany.com"]);
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))),x=>x.toString(16).padStart(2,"0")).join("");
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")||"",type=req.headers.get("content-type")||"";
 const headers={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Origin":origins.has(origin)?origin:"https://torontofinancecompany.com","Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"POST,OPTIONS"};
 const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
 if(req.method==="OPTIONS")return origins.has(origin)?new Response(null,{status:204,headers}):out({ok:false},403);
 if(req.method!=="POST")return out({ok:false,error:"An explicit unsubscribe action is required."},405);
 if(Number(req.headers.get("content-length")||0)>8192)return out({ok:false,error:"Request too large"},413);
 let token:string="";
 try {
  if(type.startsWith("application/json")&&origins.has(origin)){
   const raw=await req.text();if(raw.length>1024)return out({ok:false,error:"Request too large"},413);
   const body=JSON.parse(raw);if(body?.confirm!==true)return out({ok:false,error:"Confirmation required"},400);
   token=String(body.token||"");
  }else if(type.startsWith("application/x-www-form-urlencoded")||type.startsWith("multipart/form-data")){
   // RFC 8058: email clients POST the exact one-click field. Link GETs never mutate the database.
   const body=await req.formData();if(body.get("List-Unsubscribe")!=="One-Click")return out({ok:false,error:"Invalid one-click request"},400);
   token=new URL(req.url).searchParams.get("token")||"";
  }else return out({ok:false,error:"Invalid unsubscribe request"},400);
  if(!/^[a-f0-9]{64}$/.test(token))return out({ok:false,error:"This unsubscribe link is invalid."},400);
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(url!=="https://rhevzapnzfceecfwvicp.supabase.co"||!key)return out({ok:false,error:"Unsubscribe temporarily unavailable."},503);
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await db.rpc("tfc_marketing_unsubscribe_by_hash",{p_hash:await hash(token)});
  if(error)throw error;
  if(data!==true)return out({ok:false,error:"This unsubscribe link is invalid."},404);
  return out({ok:true,message:"You have been unsubscribed from marketing emails. Your financing account and application updates are unaffected."});
 }catch{console.error("Unsubscribe request failed");return out({ok:false,error:"We could not process the unsubscribe request. Please try again or contact info@torontofinancecompany.com."},503)}
});