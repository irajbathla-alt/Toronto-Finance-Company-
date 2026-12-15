// TFC Supabase cutover guard: run with "node scripts/check-tfc-supabase-cutover.mjs"
// This is deliberately read-only. It cannot submit, delete or migrate client data.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
const root=process.cwd();
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const pages=['index.html','apply.html','login.html','verify-email.html','client-dashboard.html','admin.html'];
const scripts=['app.js','tfc-stage-config.js','tfc-client-parity-bridge-v4.js','tfc-admin-parity-bridge.js','admin-supabase-parity-v2.js','admin-supabase-parity-extensions.js'];
let count=0;
for(const name of [...pages,...scripts]){
 assert.ok(fs.existsSync(path.join(root,name)),'Missing required file: '+name);
 count++;
}
for(const name of pages){
 const html=read(name);
 for(const match of html.matchAll(/<script\b([^>]*)\bsrc=["']([^"']+)["'][^>]*>/gi)){
  const src=match[2].split('?')[0];
  if(/^(https?:)?\/\//.test(src))continue;
  assert.ok(fs.existsSync(path.join(root,src)),name+' references missing script '+src);
  count++;
 }
 // Verify inline JS syntax without executing it or contacting services.
 for(const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
  if(/\bsrc\s*=/.test(script[1])||!script[2].trim())continue;
  const tmp=path.join(os.tmpdir(),'tfc-cutover-inline-'+process.pid+'-'+count+'.mjs');
  fs.writeFileSync(tmp,script[2]);
  const checked=spawnSync(process.execPath,['--check',tmp],{encoding:'utf8'});
  fs.unlinkSync(tmp);
  assert.equal(checked.status,0,name+' invalid inline JavaScript: '+checked.stderr);
  count++;
 }
}
for(const name of scripts){
 const checked=spawnSync(process.execPath,['--check',path.join(root,name)],{encoding:'utf8'});
 assert.equal(checked.status,0,name+' invalid JavaScript: '+checked.stderr);
 count++;
}
const app=read('app.js');
assert.match(app,/destination === 'apply'\) window\.location\.href = 'apply\.html'/);
assert.match(app,/destination === 'dashboard'\) window\.location\.href = 'login\.html'/);
count+=2;
const apply=read('apply.html');
assert.match(apply,/GoogleAuthProvider/);
assert.match(apply,/promptGoogleBusinessDetails\(/);
assert.match(apply,/user\.displayName/);
assert.match(apply,/client-dashboard\.html\?apply=1/);
assert.match(apply,/verify-email\.html/);
assert.doesNotMatch(apply.slice(apply.indexOf('googleButton.addEventListener("click"'),apply.indexOf('googleButton.addEventListener("click"')+230),/validateProfile\(/);
count+=6;
const login=read('login.html');
assert.match(login,/client-dashboard\.html/);
assert.match(login,/admin\.html/);
assert.match(login,/apply\.html/);
count+=3;
const verify=read('verify-email.html');
assert.match(verify,/client-dashboard\.html\?apply=1/);
assert.match(verify,/business-profile/);
count+=2;
const dashboard=read('client-dashboard.html');
assert.match(dashboard,/clientGoogleLogin/);
assert.match(dashboard,/tfcGoogleBusinessOverlay/);
assert.match(dashboard,/openApplicationFlow\(\)/);
assert.match(dashboard,/tfc-client-parity-bridge-v4\.js/);
count+=4;
const admin=read('admin.html');
assert.match(admin,/tfc-admin-parity-bridge\.js/);
assert.match(admin,/admin-supabase-parity-v2\.js/);
assert.match(read('admin-supabase-parity-v2.js'),/new Date\(b\.created/);
assert.match(read('tfc-admin-parity-bridge.js'),/business:row\.business_name/);
count+=4;
const edge=read('tfc-supabase/functions/tfc-crm-staging/index.ts');
assert.match(edge,/client_folder_path/);
assert.match(edge,/business-profile/);
assert.match(edge,/client_uid/);
assert.match(edge,/Firebase|firebase/);
count+=4;
console.log('TFC Supabase original-URL cutover static checks passed ('+count+' assertions).');
console.log('Does NOT replace Firebase login, upload, email delivery, mobile browser or hosting smoke tests.');
