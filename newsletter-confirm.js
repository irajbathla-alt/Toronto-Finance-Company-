(() => {
const token=location.hash.slice(1),button=document.getElementById("confirm"),status=document.getElementById("status");
const message=(text,ok)=>{status.hidden=false;status.textContent=text;status.className=ok?"ok":"error"};
if(!/^[a-f0-9]{64}$/.test(token)){button.hidden=true;message("This confirmation link is invalid or expired. Please request a new link on our website.",false);return}
button.addEventListener("click",async()=>{
 button.disabled=true;button.textContent="Confirming…";
 try{const r=await fetch("https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-newsletter-signup/confirm",{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",body:JSON.stringify({token})});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"Unable to confirm your subscription.");message(d.message,true);button.hidden=true;history.replaceState(null,"",location.pathname);document.getElementById("intro").textContent="Welcome to our newsletter.";}catch(e){message(e.message||"Unable to confirm your subscription.",false);button.textContent="Confirm Subscription";button.disabled=false}
});
})();