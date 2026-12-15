// TFC Supabase CRM configuration. Firebase Authentication retained; never calls Google Apps Script.
window.TFC_CONFIG={
 apiUrl:"https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-crm-staging",
 minimumStatements:6,
 demoMode:false,
 requestTimeout:30000,
 build:"20261110-fb-debug-v8"
};
(function preserveMotionSystem(){
 if(!document.querySelector('link[data-tfc-motion]')){
  const link=document.createElement('link');
  link.rel='stylesheet';
  link.href='motion.css?v=20260806-2';
  link.dataset.tfcMotion='true';
  document.head.appendChild(link);
 }
 if(!document.querySelector('script[data-tfc-motion]')){
  const script=document.createElement('script');
  script.src='motion.js?v=20260806-2';
  script.defer=true;script.dataset.tfcMotion='true';
  document.head.appendChild(script);
 }
})();
