const ORIGIN='https://pramodyasci.github.io',APP=ORIGIN+'/my-cinema/',SCOPE='https://www.googleapis.com/auth/drive.appdata',te=new TextEncoder();
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const rand=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const hash=async s=>b64(await crypto.subtle.digest('SHA-256',te.encode(s)));
const now=()=>Math.floor(Date.now()/1000);
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const cors={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Vary':'Origin','Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
const json=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{...cors,'Content-Type':'application/json','X-Content-Type-Options':'nosniff'}});
const bounce=(state,ok)=>new Response(null,{status:303,headers:{Location:APP+'#lumi-auth='+encodeURIComponent(state)+'&result='+(ok?'ok':'failed'),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const GOOGLE='https://oauth2.googleapis.com/token';
async function cryptKey(env){let raw=un64(env.ENC_KEY);if(raw.length!==32)throw Error('configuration');return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt'])}
async function seal(env,value,context){const iv=crypto.getRandomValues(new Uint8Array(12));let buf=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:te.encode(context)},await cryptKey(env),te.encode(value));return b64(iv)+'.'+b64(buf)}
async function open(env,value,context){let [iv,buf]=value.split('.');return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(iv),additionalData:te.encode(context)},await cryptKey(env),un64(buf)))}
async function google(env,fields){let res=await fetch(GOOGLE,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,...fields}),redirect:'error'});return {ok:res.ok,data:await res.json()}}
async function getPublic(jwk){if(!jwk||jwk.kty!=='EC'||jwk.crv!=='P-256'||!validId(jwk.x)||!validId(jwk.y)||jwk.d)throw Error('invalid key');return crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:jwk.x,y:jwk.y,ext:true},{name:'ECDSA',namedCurve:'P-256'},false,['verify'])}
function configured(env){return !!(env.DB&&env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.ENC_KEY&&env.ALLOWED_EMAIL&&env.CALLBACK_URL)}
async function fetchHandler(request,env){
const u=new URL(request.url),path=u.pathname;
if(path==='/health'&&request.method==='GET')return json({ready:configured(env)});
if(!configured(env))return json({error:'Not configured'},503);
if(path==='/callback'&&request.method==='GET'){
 const state=u.searchParams.get('state');if(!validId(state))return bounce('',false);
 const pending=await env.DB.prepare('DELETE FROM pending WHERE id=? AND expires>? RETURNING pub,verifier').bind(state,now()).first();
 if(!pending||!u.searchParams.get('code')||u.searchParams.has('error'))return bounce(state,false);
 try{
  const {ok,data}=await google(env,{grant_type:'authorization_code',code:u.searchParams.get('code'),code_verifier:await open(env,pending.verifier,'pending:'+state),redirect_uri:env.CALLBACK_URL});
  if(!ok||!data.refresh_token||!data.access_token||String(data.scope||'').split(' ').indexOf(SCOPE)<0)return bounce(state,false);
  const info=await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',{headers:{Authorization:'Bearer '+data.access_token},redirect:'error'});
  if(!info.ok)return bounce(state,false);
  const email=(await info.json()).user?.emailAddress?.toLowerCase();
  if(!email||email!==env.ALLOWED_EMAIL.trim().toLowerCase())return bounce(state,false);
  await env.DB.prepare('INSERT INTO sessions(id,pub,refresh,expires) VALUES(?,?,?,?)').bind(state,pending.pub,await seal(env,data.refresh_token,'session:'+state),now()+180*86400).run();
  return bounce(state,true);
 }catch{return bounce(state,false)}
}
if(request.headers.get('Origin')!==ORIGIN)return json({error:'Forbidden'},403);
if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
if(request.method!=='POST'||!['/enroll','/token','/disconnect'].includes(path))return json({error:'Not found'},404);
if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return json({error:'JSON required'},415);
const raw=await request.text();if(raw.length>2000)return json({error:'Invalid request'},400);
let body;try{body=JSON.parse(raw)}catch{return json({error:'Invalid request'},400)}
if(path==='/enroll'){
 try{await getPublic(body.publicKey)}catch{return json({error:'Invalid device key'},400)}
 const state=rand(),verifier=rand(),key={kty:'EC',crv:'P-256',x:body.publicKey.x,y:body.publicKey.y};
 await env.DB.prepare('DELETE FROM pending WHERE expires<?').bind(now()).run();
 const pendingCount=await env.DB.prepare('SELECT count(*) AS count FROM pending').first();if(pendingCount.count>=50)return json({error:'Try again later'},429);await env.DB.prepare('INSERT INTO pending(id,pub,verifier,expires) VALUES(?,?,?,?)').bind(state,JSON.stringify(key),await seal(env,verifier,'pending:'+state),now()+600).run();
 const params=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:env.CALLBACK_URL,response_type:'code',scope:SCOPE,access_type:'offline',prompt:'consent select_account',state,code_challenge:await hash(verifier),code_challenge_method:'S256'});
 return json({id:state,url:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
}
const {id,nonce,stamp,sig}=body;
if(!validId(id)||!validId(nonce)||!Number.isSafeInteger(stamp)||Math.abs(now()-stamp)>60||typeof sig!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(sig))return json({error:'Invalid proof'},400);
const row=await env.DB.prepare('SELECT pub,refresh,expires FROM sessions WHERE id=?').bind(id).first();if(!row||row.expires<now())return json({error:'Reconnect Google Drive'},401);
const key=await getPublic(JSON.parse(row.pub));if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,un64(sig),te.encode(['lumi-v1',id,path,nonce,stamp].join('\n'))))return json({error:'Invalid proof'},403);
await env.DB.prepare('DELETE FROM nonces WHERE expires<?').bind(now()).run();
const used=await env.DB.prepare('INSERT OR IGNORE INTO nonces(id,expires) VALUES(?,?)').bind(id+':'+nonce,now()+120).run();if(used.meta.changes!==1)return json({error:'Replay'},409);
if(path==='/disconnect'){await env.DB.prepare('DELETE FROM sessions WHERE id=?').bind(id).run();return json({ok:true})}
let refresh=await open(env,row.refresh,'session:'+id);
let {ok,data}=await google(env,{grant_type:'refresh_token',refresh_token:refresh});
if(!ok||!data.access_token){if(data.error==='invalid_grant'){await env.DB.prepare('DELETE FROM sessions WHERE id=?').bind(id).run();return json({error:'Reconnect Google Drive'},401)}return json({error:'Google unavailable'},503)}
await env.DB.prepare('UPDATE sessions SET refresh=?,expires=? WHERE id=?').bind(await seal(env,data.refresh_token||refresh,'session:'+id),now()+180*86400,id).run();
return json({access_token:data.access_token,expires_in:Math.min(Number(data.expires_in)||3600,3600)});
}
export default {async fetch(request,env){try{return await fetchHandler(request,env)}catch{return json({error:'Service unavailable'},503)}}};
