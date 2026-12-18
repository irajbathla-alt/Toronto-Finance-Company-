(() => {
"use strict";
const $=id=>document.getElementById(id),root=$("admin"),rail=$("tfcRailEligibility"),dialog=$("tfcEligibilityDialog");
if(!root||!rail||!dialog)return;
const api="https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-eligibility";
let filter="new",page=0,total=0,busy=false,activeEpoch=0,summaryPending=false;
const visible=()=>!root.classList.contains("hidden");
const make=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
const money=v=>v!==""&&v!==null&&v!==undefined&&Number.isFinite(Number(v))?new Intl.NumberFormat("en-CA",{style:"currency",currency:"CAD",maximumFractionDigits:0}).format(Number(v)):"—";
const date=v=>v?new Date(v).toLocaleString("en-CA",{dateStyle:"medium",timeStyle:"short"}):"—";
const notice=(s)=>$("elgNotice").textContent=s;
async function request(path,body){
 const [app,authLib]=await Promise.all([import("https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js"),import("https://www.gstatic.com/firebasejs/13.2.0/firebase-auth.js")]);
 const auth=authLib.getAuth(app.getApp("tfc-admin-portal")),token=await auth.currentUser?.getIdToken();
 if(!token)throw Error("Please sign in again.");
 const r=await fetch(api+"/"+path,{method:body===undefined?"GET":"POST",headers:{"Authorization":"Bearer "+token,...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store"});
 let data;try{data=await r.json()}catch{throw Error("Eligibility service unavailable.")}
 if(!r.ok||!data.ok)throw Error(data.error||"Unable to load eligibility inquiries.");
 return data;
}
function count(n){
 n=Number(n)||0;$("elgCount").textContent=n;$("elgBadge").textContent=n>99?"99+":String(n);$("elgBadge").hidden=n===0;
 rail.setAttribute("aria-label","Eligibility inquiries, "+n+" new");
}
function value(a,k){return a[k]||"—"}
function showRows(rows){
 const list=$("elgRows");list.replaceChildren();
 if(!rows.length){list.append(make("p",filter==="new"?"No new eligibility inquiries.":"No submitted eligibility inquiries yet."));return}
 for(const row of rows){
  const a=row.assessment||{},card=make("details",undefined,"elg-row"),summary=make("summary",undefined,"elg-summary");
  const left=make("div"),mid=make("div"),right=make("div");
  left.append(make("div",row.business_name||"Business inquiry","elg-title"),make("span",row.client_name+" · "+date(row.created_at),"elg-sub"));
  const low=money(a.displayed_estimate_low),high=money(a.displayed_estimate_high),range=low==="—"&&high==="—"?"—":low===high?low:low+" – "+high;
  mid.append(make("div",range,"elg-amount"),make("span","Preliminary estimate · Requested "+money(a.requested_amount),"elg-sub"));
  right.append(make("span",row.status==="new"?"New":"Reviewed","elg-status "+row.status),make("span","View details ▾","elg-sub"));summary.append(left,mid,right);card.append(summary);
  const dl=make("dl",undefined,"elg-detailgrid");
  const detail=(label,v)=>{const field=make("div");field.append(make("dt",label),make("dd",v||"—"));dl.append(field)};
  for(const [label,v] of [["Email",row.email],["Phone",row.phone],["Business industry",value(a,"industry")],["Time in business",a.time_in_business_months?a.time_in_business_months+" months":"—"],["Monthly deposits",money(a.monthly_deposits)],["Requested amount",money(a.requested_amount)],["Estimated range (unverified)",range],["Estimated credit range",value(a,"estimated_credit")],["Recent NSFs",value(a,"nsf_last_3_months")],["Negative balances",value(a,"negative_balances")],["Existing financing facilities",value(a,"active_financing_facilities")],["Monthly financing payments",money(a.monthly_financing_payments)],["Deposit trend",value(a,"deposit_trend")],["Statement months available",value(a,"statement_months_available")],["Lenders displayed by checker",value(a,"recommended_lenders")],["Assessment model",value(a,"eligibility_model_version")],["Reported strengths",value(a,"strengths")],["Reported risks",value(a,"risks")]])detail(label,v);
  card.append(dl);
  const actions=make("div",undefined,"elg-detail-actions");actions.append(make("span",row.reviewed_at?"Reviewed "+date(row.reviewed_at):"Self-reported data. Advisor review required.","elg-sub"));
  if(row.status==="new"){const button=make("button","Mark Reviewed","quick");button.type="button";button.addEventListener("click",async()=>{button.disabled=true;try{await request("review",{id:row.id});await load();}catch(e){notice(e.message);button.disabled=false;}});actions.append(button);}
  card.append(actions);list.append(card);
 }
}
function pages(){const first=total?page*40+1:0,last=Math.min((page+1)*40,total);$("elgPage").textContent=first+"–"+last+" of "+total;$("elgPrev").disabled=busy||page===0;$("elgNext").disabled=busy||last>=total;}
async function load(){
 if(!visible()||!dialog.open||busy)return;
 busy=true;const epoch=activeEpoch;notice("Loading inquiries…");pages();$("elgRefresh").disabled=true;
 try{const data=await request("list?status="+filter+"&page="+page);if(epoch!==activeEpoch||!visible()||!dialog.open)return;
  total=data.total||0;if(page>0&&page*40>=total){page=Math.max(0,Math.ceil(total/40)-1);busy=false;await load();return}
  count(data.new_count);showRows(data.rows||[]);notice("");
 }catch(e){if(epoch===activeEpoch)notice(e.message);}
 finally{if(epoch===activeEpoch){busy=false;$("elgRefresh").disabled=false;pages()}}
}
async function refreshCount(){if(!visible()||summaryPending||dialog.open)return;summaryPending=true;const epoch=activeEpoch;try{const d=await request("summary");if(epoch===activeEpoch&&visible())count(d.new_count)}catch{/* do not interrupt application work */}finally{summaryPending=false}}
function close(){if(dialog.open)dialog.close()}
rail.addEventListener("click",()=>{if(!visible())return;for(const b of $("tfcAdminRail").querySelectorAll("button"))b.removeAttribute("aria-current");rail.setAttribute("aria-current","page");if(!dialog.open)dialog.showModal();page=0;filter="new";for(const b of dialog.querySelectorAll("[data-elg-filter]"))b.setAttribute("aria-pressed",b.dataset.elgFilter===filter?"true":"false");load()});
$("tfcEligibilityClose").addEventListener("click",close);
dialog.addEventListener("close",()=>{activeEpoch++;busy=false;$("elgRefresh").disabled=false;$("elgRows").replaceChildren();notice("");rail.removeAttribute("aria-current");$("tfcRailDashboard")?.setAttribute("aria-current","page");});
$("elgRefresh").addEventListener("click",load);
for(const b of dialog.querySelectorAll("[data-elg-filter]"))b.addEventListener("click",()=>{if(busy)return;filter=b.dataset.elgFilter;page=0;for(const peer of dialog.querySelectorAll("[data-elg-filter]"))peer.setAttribute("aria-pressed",peer===b?"true":"false");load()});
$("elgPrev").addEventListener("click",()=>{if(!busy&&page>0){page--;load()}});
$("elgNext").addEventListener("click",()=>{if(!busy&&(page+1)*40<total){page++;load()}});
new MutationObserver(()=>{if(visible())refreshCount();else{activeEpoch++;close();count(0);$("elgRows").replaceChildren()}}).observe(root,{attributes:true,attributeFilter:["class"]});
$("logoutBtn")?.addEventListener("click",()=>{activeEpoch++;close();count(0);$("elgRows").replaceChildren()});
setInterval(()=>{if(visible()&&document.visibilityState==="visible"){if(dialog.open){}else refreshCount()}},45000);
if(visible())refreshCount();
})();