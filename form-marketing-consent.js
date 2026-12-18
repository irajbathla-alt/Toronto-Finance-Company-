/* Optional, separately confirmed newsletter consent for forms. No pop-up or cookies. */
(function(){
  "use strict";
  const api="https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-newsletter-signup";
  let config=null;
  function choice(id){
    const checkbox=document.getElementById(id);
    return checkbox && checkbox.checked && config && !checkbox.closest("[hidden]") ? {version:config.version} : null;
  }
  async function subscribe(email,selected,source){
    if(!selected)return null;
    const response=await fetch(api+"/subscribe",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:String(email||"").trim(),consent:true,version:selected.version,source:source,website_field:""}),cache:"no-store",keepalive:true});
    const result=await response.json();
    if(!response.ok||result.ok!==true)throw new Error("Newsletter confirmation could not be requested.");
    return result;
  }
  async function mount(){
    const rows=Array.from(document.querySelectorAll("[data-tfc-marketing-consent]"));
    if(!rows.length)return;
    try{
      const response=await fetch(api+"/config",{cache:"no-store"});
      const result=await response.json();
      if(!response.ok||!result.ok||!result.enabled||typeof result.consent!=="string"||typeof result.version!=="string")return;
      config=result;
      for(const row of rows){
        row.querySelector("[data-tfc-marketing-text]").textContent=config.consent;
        row.querySelector("input").disabled=false;
        row.hidden=false;
        const panel=row.closest(".tfc-consent-panel");
        if(panel)panel.hidden=false;
      }
    }catch(_){/* If the consent service is unavailable, leave opt-in hidden. */}
  }
  window.TFCFormMarketing={choice,subscribe};
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();
