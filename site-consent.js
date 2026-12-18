(() => {
"use strict";
if(document.getElementById("tfcPrivacyControls"))return;
const settingsKey="tfc-privacy-preferences-v1",dismissKey="tfc-newsletter-dismissed-v1";
const api="https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-newsletter-signup";
const $=id=>document.getElementById(id);
const read=(key)=>{try{return JSON.parse(localStorage.getItem(key)||"null")}catch{return null}};
const write=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}};
const isHome=location.pathname==="/"||location.pathname==="/index.html";
let preferences=read(settingsKey),newsletterConfig=null,newsletterTimer=0,hasDismissed=false,submitting=false,focusBefore=null;
if(!preferences||preferences.version!==1||!Number.isFinite(preferences.expires)||preferences.expires<=Date.now())preferences=null;
const root=document.createElement("div");root.id="tfcPrivacyControls";
root.innerHTML='<div class="tfc-consent-footer"><button id="tfcCookieSettings" type="button">Cookie Preferences</button><button id="tfcNewsletterLink" type="button" hidden>Subscribe to Newsletter</button></div>'+
 '<section class="tfc-cookie-banner" id="tfcCookieBanner" aria-label="Cookie consent" hidden><div><h2>Your privacy matters.</h2><p>We use essential browser storage for website functionality and security. You can choose whether to allow optional analytics or marketing tracking. <a href="/privacy.html">Privacy Policy</a></p></div><div class="tfc-consent-actions"><button class="tfc-consent-outline" id="tfcCookieReject" type="button">Reject Optional</button><button class="tfc-consent-outline" id="tfcCookieCustomize" type="button">Manage Preferences</button><button class="tfc-consent-primary" id="tfcCookieAccept" type="button">Accept All</button></div></section>'+
 '<dialog class="tfc-consent-dialog" id="tfcCookieDialog" aria-labelledby="tfcCookieTitle"><div class="tfc-consent-dialog-head"><h2 id="tfcCookieTitle">Cookie Preferences</h2><button class="tfc-consent-close" type="button" id="tfcCookieClose" aria-label="Close preferences">×</button></div><p>Choose how this website may use optional browser tracking. No optional analytics or advertising tags are currently enabled on these public pages.</p><div class="tfc-consent-option"><div><strong>Essential storage</strong><p>Website functionality, security and remembering your privacy choices.</p></div><span class="tfc-consent-required">Always on</span></div><label class="tfc-consent-option"><div><strong>Analytics</strong><p>Permit optional measurement of website usage if enabled for this purpose.</p></div><input id="tfcCookieAnalytics" type="checkbox"></label><label class="tfc-consent-option"><div><strong>Marketing tracking</strong><p>Permit optional advertising measurement if enabled for this purpose. This does not subscribe you to email marketing.</p></div><input id="tfcCookieMarketing" type="checkbox"></label><div class="tfc-consent-actions"><button class="tfc-consent-outline" id="tfcCookieDialogReject" type="button">Reject Optional</button><button class="tfc-consent-primary" id="tfcCookieSave" type="button">Save Preferences</button></div><p class="tfc-consent-small">You can change these preferences at any time. <a href="/privacy.html">Privacy Policy</a></p></dialog>'+
 '<dialog class="tfc-consent-dialog tfc-newsletter-dialog" id="tfcNewsletterDialog" aria-labelledby="tfcNewsletterTitle"><div class="tfc-newsletter-inner"><button class="tfc-consent-close tfc-newsletter-close" type="button" id="tfcNewsletterClose" aria-label="Close newsletter signup">×</button><div class="tfc-newsletter-brand">TORONTO FINANCE COMPANY</div><div class="tfc-newsletter-topline">BUSINESS FINANCING SOLUTIONS</div><h2 id="tfcNewsletterTitle">Stay connected.</h2><p class="tfc-newsletter-lead">Financing insights, business updates and opportunities — delivered to your inbox.</p><form id="tfcNewsletterForm"><label class="tfc-newsletter-email-label" for="tfcNewsletterEmail">Email address</label><input type="email" id="tfcNewsletterEmail" name="email" placeholder="you@company.com" autocomplete="email" maxlength="254" required><div class="tfc-newsletter-trap" aria-hidden="true"><label for="tfcNewsletterWebsite">Leave this field empty</label><input id="tfcNewsletterWebsite" type="text" name="website_field" tabindex="-1" autocomplete="off"></div><label class="tfc-newsletter-consent"><input id="tfcNewsletterConsent" type="checkbox" required><span id="tfcNewsletterConsentText"></span></label><button class="tfc-consent-primary tfc-newsletter-submit" id="tfcNewsletterSubmit" type="submit">Subscribe</button><p class="tfc-consent-small">We will email you a confirmation link. <a href="/privacy.html">Privacy Policy</a></p><p id="tfcNewsletterStatus" role="status" aria-live="polite" hidden></p></form></div></dialog>';
document.body.append(root);
document.body.classList.add("tfc-privacy-controls-mounted");
const banner=$("tfcCookieBanner"),cookieDialog=$("tfcCookieDialog"),newsletterDialog=$("tfcNewsletterDialog");
// A manual popover uses the browser's top layer without blocking the page.
// Unlike a fixed child of an animated body, its containing block is the viewport.
let bannerInTopLayer=false;
function showCookieBanner(){
 banner.hidden=false;
 if(typeof banner.showPopover==="function"){
  try{banner.setAttribute("popover","manual");banner.showPopover();bannerInTopLayer=true;}
  catch{banner.removeAttribute("popover");bannerInTopLayer=false;}
 }
}
function hideCookieBanner(){
 if(bannerInTopLayer){try{banner.hidePopover()}catch{}bannerInTopLayer=false;}
 banner.hidden=true;
}
const current=()=>({necessary:true,analytics:preferences?.analytics===true,marketing:preferences?.marketing===true,version:1});
window.TFCPrivacyPreferences=Object.freeze({get:current,allows:category=>category==="necessary"||(["analytics","marketing"].includes(category)&&current()[category]===true)});
function signal(){window.dispatchEvent(new CustomEvent("tfc:privacy-preference",{detail:current()}))}
function openDialog(d){focusBefore=document.activeElement;if(!d.open)d.showModal()}
function closeDialog(d){if(d.open)d.close();if(focusBefore&&document.contains(focusBefore))focusBefore.focus({preventScroll:true})}
function scheduleNewsletter(){
 clearTimeout(newsletterTimer);
 if(!isHome||!newsletterConfig||!preferences||hasDismissed||newsletterDialog.open||cookieDialog.open)return;
 const prev=read(dismissKey);
 if(prev&&Number(prev.until)>Date.now())return;
 newsletterTimer=setTimeout(()=>{if(document.visibilityState==="visible"&&!cookieDialog.open&&!newsletterDialog.open&&!document.activeElement?.matches("input,textarea,select")&&newsletterConfig){showNewsletter()}},12000);
}
function savePreferences(analytics,marketing){
 preferences={version:1,analytics,marketing,savedAt:Date.now(),expires:Date.now()+180*86400000};
 write(settingsKey,preferences);hideCookieBanner();closeDialog(cookieDialog);signal();scheduleNewsletter();
}
function openPreferences(){
 clearTimeout(newsletterTimer);$("tfcCookieAnalytics").checked=preferences?.analytics===true;$("tfcCookieMarketing").checked=preferences?.marketing===true;openDialog(cookieDialog);
}
function dismissNewsletter(days=14){hasDismissed=true;write(dismissKey,{until:Date.now()+days*86400000});closeDialog(newsletterDialog)}
function showNewsletter(){
 if(!newsletterConfig||cookieDialog.open)return;
 clearTimeout(newsletterTimer);$("tfcNewsletterConsentText").textContent=newsletterConfig.consent;$("tfcNewsletterConsent").checked=false;
 $("tfcNewsletterStatus").hidden=true;$("tfcNewsletterStatus").textContent="";$("tfcNewsletterForm").hidden=false;
 openDialog(newsletterDialog);
}
$("tfcCookieSettings").addEventListener("click",openPreferences);
$("tfcCookieCustomize").addEventListener("click",openPreferences);
$("tfcCookieAccept").addEventListener("click",()=>savePreferences(true,true));
$("tfcCookieReject").addEventListener("click",()=>savePreferences(false,false));
$("tfcCookieDialogReject").addEventListener("click",()=>savePreferences(false,false));
$("tfcCookieSave").addEventListener("click",()=>savePreferences($("tfcCookieAnalytics").checked,$("tfcCookieMarketing").checked));
$("tfcCookieClose").addEventListener("click",()=>{closeDialog(cookieDialog);scheduleNewsletter()});
cookieDialog.addEventListener("cancel",e=>{e.preventDefault();closeDialog(cookieDialog);scheduleNewsletter()});
$("tfcNewsletterLink").addEventListener("click",showNewsletter);
$("tfcNewsletterClose").addEventListener("click",()=>dismissNewsletter());
newsletterDialog.addEventListener("cancel",e=>{e.preventDefault();dismissNewsletter()});
$("tfcNewsletterForm").addEventListener("submit",async e=>{
 e.preventDefault();if(submitting||!newsletterConfig||!$("tfcNewsletterConsent").checked)return;
 submitting=true;const btn=$("tfcNewsletterSubmit"),status=$("tfcNewsletterStatus");
 btn.disabled=true;btn.textContent="Sending confirmation…";status.hidden=true;
 try{
  const r=await fetch(api+"/subscribe",{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",body:JSON.stringify({email:$("tfcNewsletterEmail").value,consent:true,version:newsletterConfig.version,source:location.pathname,website_field:$("tfcNewsletterWebsite").value})});
  const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||"Unable to subscribe right now.");
  status.textContent=data.message;status.hidden=false;status.className="tfc-consent-success";$("tfcNewsletterEmail").value="";$("tfcNewsletterConsent").checked=false;
  hasDismissed=true;write(dismissKey,{until:Date.now()+30*86400000});
 }catch(error){status.textContent=error.message||"Unable to subscribe right now.";status.hidden=false;status.className="tfc-consent-error"}
 finally{submitting=false;btn.disabled=false;btn.textContent="Subscribe"}
});
if(preferences)hideCookieBanner();else showCookieBanner();signal();
fetch(api+"/config",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(data=>{if(data?.enabled===true&&typeof data.consent==="string"&&typeof data.version==="string"){newsletterConfig=data;$("tfcNewsletterLink").hidden=false;scheduleNewsletter()}}).catch(()=>{});
})();