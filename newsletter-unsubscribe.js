(() => {
const button=document.getElementById("unsubscribe"),status=document.getElementById("status"),intro=document.getElementById("intro"),token=location.hash.slice(1);
const message=(s,ok)=>{status.textContent=s;status.className=ok?"ok":"error";status.hidden=false};
const preview=new URLSearchParams(location.search).get("preview")==="1";
if(preview){intro.textContent="This is a test preview. No real subscriber will be unsubscribed.";button.textContent="Preview Unsubscribe";button.addEventListener("click",()=>{message("Preview successful. No subscriber data was changed.",true);button.hidden=true});return}
if(!/^[a-f0-9]{64}$/.test(token)){button.hidden=true;message("This link is invalid. Please use the unsubscribe link in your email or contact us.",false);return}
button.addEventListener("click",async()=>{
 button.disabled=true;button.textContent="Unsubscribing…";
 try{
 const r=await fetch("https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-marketing-unsubscribe",{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",body:JSON.stringify({token,confirm:true})});const data=await r.json();
 if(!r.ok||!data.ok)throw Error(data.error||"Unable to unsubscribe.");
 message(data.message,true);button.hidden=true;intro.textContent="Your marketing preferences have been updated.";history.replaceState(null,"",location.pathname);
 }catch(e){message(e.message||"Unable to unsubscribe. Please try again.",false);button.disabled=false;button.textContent="Unsubscribe"}
});
})();