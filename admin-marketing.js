(() => {
'use strict';
const $=id=>document.getElementById(id);
const rail=$("tfcRailMarketing"),root=$("tfcMarketingWorkspace");
if(!rail||!root)return;
const companyEmail="info@torontofinancecompany.com";
const api="https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-marketing";
let current=null,loaded=false,dirty=false,busy=false,state={campaigns:[],subscribers:[],tests:[]},generation=0;
const fields=["subject","edition","title","intro","image","cta","link"];
const sample={subject:"Your business. Your next opportunity.",edition:"Business financing newsletter",title:"Finance your next chapter.",intro:"Every business has a different journey. Explore flexible financing options for working capital, equipment and your next stage of growth.",image:"",cta:"Explore financing",link:"https://torontofinancecompany.com",sections:[{title:"Working capital",body:"Learn how financing can help you manage everyday business expenses and plan ahead.",image:"",link:"https://torontofinancecompany.com",label:"Learn more"},{title:"Ready for your next step?",body:"Connect with our team to discuss financing options for your business. All approvals are subject to lender due diligence and discretion.",image:"",link:"https://torontofinancecompany.com/apply/",label:"Apply now"}]};
const val=id=>$(id).value;
const set=(id,v)=>{$(id).value=v??""};
const msg=(s,err=false)=>{$("mkNotice").textContent=s;$("mkNotice").className=err?"notice error":"notice"};
async function request(path,body){
 const [app,authLib]=await Promise.all([import("https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js"),import("https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js")]);
 const auth=authLib.getAuth(app.getApp("tfc-admin-portal"));
 const token=await auth.currentUser?.getIdToken();
 if(!token)throw Error("Please sign in to the administrator portal again.");
 const r=await fetch(api+"/"+path,{method:body===undefined?"GET":"POST",headers:{"Authorization":"Bearer "+token,...(body===undefined?{}:{"Content-Type":"application/json"})},cache:"no-store",body:body===undefined?undefined:JSON.stringify(body)});
 let j;try{j=await r.json()}catch{throw Error("Marketing service is unavailable.");}
 if(!r.ok||!j.ok)throw Error(j.error||"Marketing request failed.");return j;
}
function content(){
 const data=Object.fromEntries(fields.map(k=>[k,val("mk_"+k)]));
 data.sections=[0,1].map(i=>Object.fromEntries(["title","body","image","link","label"].map(k=>[k,val("mk_"+i+"_"+k)])));
 return data;
}
function fill(c,id=null){
 current=id;generation++;dirty=false;
 for(const k of fields)set("mk_"+k,c[k]);
 for(let i=0;i<2;i++)for(const k of ["title","body","image","link","label"])set("mk_"+i+"_"+k,c.sections?.[i]?.[k]);
 $("mkDraftLabel").textContent=id?"Saved draft":"New draft";
 $("mkPreview").removeAttribute("srcdoc");
 $("mkPreviewPlaceholder").hidden=false;$("mkPreview").hidden=true;
}
function td(tr,s){const x=document.createElement("td");x.textContent=s??"";tr.append(x);return x;}
function button(label,handler){const b=document.createElement("button");b.type="button";b.className="quick";b.textContent=label;b.addEventListener("click",handler);return b}
function time(v){return v?new Date(v).toLocaleString("en-CA",{dateStyle:"medium",timeStyle:"short"}):"—";}
function draw(){
 $("mkDraftCount").textContent=state.campaigns.length;
 $("mkSubscriberCount").textContent=state.subscribers.filter(x=>x.status==="subscribed").length;
 $("mkTestCount").textContent=state.tests.filter(x=>x.status==="accepted").length;
 $("mkDelivery").textContent=state.smtp_ready?"Company test sender ready":"Company test sender not configured";
 const drafts=$("mkDraftRows");drafts.replaceChildren();
 for(const c of state.campaigns){const tr=document.createElement("tr");td(tr,c.subject);td(tr,time(c.updated_at));const a=td(tr,"");a.append(button("Open",()=>{if(busy||!confirmDiscard())return;fill(c.content,c.id);tab("compose");msg("Opened saved newsletter.");}));drafts.append(tr);}
 if(!state.campaigns.length){const tr=document.createElement("tr");const c=td(tr,"No saved newsletters yet.");c.colSpan=3;drafts.append(tr);}
 const contacts=$("mkAudienceRows");contacts.replaceChildren();
 for(const c of state.subscribers){const tr=document.createElement("tr");td(tr,c.name||"—");td(tr,c.email);td(tr,c.audience);td(tr,time(c.consent_at));td(tr,c.status);const a=td(tr,"");if(c.status==="subscribed")a.append(button("Unsubscribe",()=>{if(confirm("Record this contact as unsubscribed?"))run(async()=>{await request("unsubscribe",{id:c.id});await refresh();msg("Contact unsubscribed.");})}));contacts.append(tr);}
 if(!state.subscribers.length){const tr=document.createElement("tr");const c=td(tr,"No consented subscribers added yet.");c.colSpan=6;contacts.append(tr);}
 const tests=$("mkTestRows");tests.replaceChildren();
 for(const t of state.tests){const tr=document.createElement("tr");td(tr,state.campaigns.find(c=>c.id===t.campaign_id)?.subject||"Newsletter");td(tr,t.status==="accepted"?"Accepted by SMTP":t.status);td(tr,time(t.created_at));tests.append(tr);}
 if(!state.tests.length){const tr=document.createElement("tr");td(tr,"No test emails sent.").colSpan=3;tests.append(tr);}
}
async function refresh(){state=await request("dashboard");loaded=true;draw();}
function confirmDiscard(){return !dirty||confirm("Discard unsaved newsletter changes?");}
function tab(name){
 for(const b of root.querySelectorAll("[data-mk-tab]")){const selected=b.dataset.mkTab===name;b.setAttribute("aria-selected",selected?"true":"false");}
 for(const p of root.querySelectorAll("[data-mk-panel]"))p.hidden=p.dataset.mkPanel!==name;
}
function setBusy(v){busy=v;for(const b of root.querySelectorAll("[data-mk-action]"))b.disabled=v;}
async function run(f){if(busy)return;setBusy(true);try{await f()}catch(e){msg(e.message||"Marketing request failed.",true)}finally{setBusy(false)}}
async function save(){
 const id=current,rev=generation;
 const r=await request("save",{id,content:content()});
 if(rev===generation){current=r.campaign.id;dirty=false;$("mkDraftLabel").textContent="Saved draft";}
 await refresh();return r.campaign.id;
}
const otherSections=()=>Array.from($("admin").children).filter(el=>el!==root&&el!==$("tfcAdminRail"));
let previous=[];
function show(){
 if(!$("admin")||$("admin").classList.contains("hidden"))return;
 if(root.hidden){previous=otherSections().map(el=>[el,el.hidden]);for(const [el]of previous)el.hidden=true;root.hidden=false;}
 for(const b of $("tfcAdminRail").querySelectorAll("button"))b.removeAttribute("aria-current");rail.setAttribute("aria-current","page");window.scrollTo({top:0,behavior:"auto"});
 if(!loaded)run(async()=>{msg("Loading marketing workspace…");await refresh();msg("");});
}
function hide(){if(root.hidden)return;root.hidden=true;for(const [el,wasHidden]of previous)el.hidden=wasHidden;previous=[];rail.removeAttribute("aria-current");}
rail.addEventListener("click",show);
for(const b of $("tfcAdminRail").querySelectorAll("button"))if(b!==rail)b.addEventListener("click",hide,true);
$("logoutBtn")?.addEventListener("click",()=>{hide();$("tfcRailDashboard")?.setAttribute("aria-current","page");loaded=false;current=null;state={campaigns:[],subscribers:[],tests:[]};draw();fill(sample);msg("");});
root.querySelectorAll("[data-mk-tab]").forEach(b=>b.addEventListener("click",()=>tab(b.dataset.mkTab)));
$("mkNew").addEventListener("click",()=>{if(busy||!confirmDiscard())return;fill(sample);tab("compose");msg("");});
$("mkRefresh").addEventListener("click",()=>run(async()=>{await refresh();msg("Marketing workspace refreshed.");}));
$("mkEditor").addEventListener("input",()=>{generation++;dirty=true;$("mkDraftLabel").textContent="Unsaved changes";});
$("mkEditor").addEventListener("submit",ev=>{ev.preventDefault();run(async()=>{await save();msg("Newsletter draft saved.");});});
$("mkShowPreview").addEventListener("click",()=>run(async()=>{const revision=generation;const r=await request("preview",{content:content()});if(revision!==generation){msg("Newsletter changed; preview again.");return;}$("mkPreview").srcdoc=r.html;$("mkPreviewPlaceholder").hidden=true;$("mkPreview").hidden=false;msg("Preview ready.");}));
$("mkSendTest").addEventListener("click",()=>{if(busy||!confirm("Send a test newsletter to "+companyEmail+" only? No subscribers will receive it."))return;run(async()=>{const id=await save();const r=await request("test",{id,confirm:true});await refresh();msg("SMTP accepted the test email for "+r.recipient+". Please confirm receipt in the inbox.");});});
$("mkAudienceForm").addEventListener("submit",ev=>{ev.preventDefault();run(async()=>{await request("subscriber",{name:val("mkName"),email:val("mkEmail"),audience:val("mkAudienceType"),consent_at:val("mkConsentDate"),consent_note:val("mkConsentNote"),express_consent:$("mkConsentCheck").checked});ev.target.reset();await refresh();msg("Consented subscriber added.");});});
fill(sample);tab("compose");draw();
})();