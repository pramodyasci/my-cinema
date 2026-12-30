/* Google Drive is the user's private data store. This client never stores history or TMDB keys locally. Optional short-lived Google access token only. */
const MyCinemaDrive = (() => {
  const scope='https://www.googleapis.com/auth/drive.appdata';
  const base='https://www.googleapis.com/drive/v3/files';
  const upload='https://www.googleapis.com/upload/drive/v3/files';
  const names={history:'my-cinema-history-v1.json',token:'my-cinema-tmdb-token-v1.json',personalSearch:'lumi-personal-search-v1.json',notInterested:'lumi-not-interested-v1.json'};
  let access=null, expires=0, tokenClient=null, queue=Promise.resolve();
  const sessionKey='my-cinema-google-session-v1',rememberKey='my-cinema-google-remember-v1';
  let remembered=false,sessionClient='',expiryTimer=null,longTerm=false,renewing=null;
  function removeRemember(){try{localStorage.removeItem(rememberKey)}catch{}remembered=false}
  function clearSession(){clearTimeout(expiryTimer);access=null;expires=0;sessionClient='';longTerm=false;try{sessionStorage.removeItem(sessionKey)}catch{}removeRemember()}
  function scheduleExpiry(){clearTimeout(expiryTimer);expiryTimer=setTimeout(clearSession,Math.max(0,expires-Date.now()));if(expiryTimer?.unref)expiryTimer.unref()}
  function storeToken(clientId,remember){let data=JSON.stringify({clientId,access,expires});try{sessionStorage.setItem(sessionKey,data)}catch{}removeRemember();if(remember){try{localStorage.setItem(rememberKey,data);remembered=true}catch{}}scheduleExpiry()}
  function restoreSession(){const id=String(window.MY_CINEMA_GOOGLE_CLIENT_ID||'');function valid(item){return item&&item.clientId===id&&typeof item.access==='string'&&item.access&&Number.isFinite(item.expires)&&item.expires>Date.now()+30000&&item.expires<=Date.now()+3600000}let item=null;try{let v=JSON.parse(localStorage.getItem(rememberKey)||'null');if(valid(v)){item=v;remembered=true}else removeRemember()}catch{removeRemember()}if(!item){try{let v=JSON.parse(sessionStorage.getItem(sessionKey)||'null');if(valid(v))item=v}catch{}}if(item){access=item.access;expires=item.expires;sessionClient=item.clientId;scheduleExpiry();return true}clearSession();return false}
  const restored=restoreSession();
  const tokenReady=()=>!!access&&Date.now()<expires-30000;
  const ready=()=>tokenReady()||longTerm;
  const isLongTerm=()=>longTerm;
  async function resumeLongTerm(force=false){if(!await LumiLongTerm.hasDevice())return false;let r=await LumiLongTerm.resume(force);if(!r)return false;clearSession();access=r.access_token;expires=Date.now()+Math.min(Number(r.expires_in),3600)*1000;longTerm=true;return true}
  async function renewLongTerm(force=false){if(!renewing)renewing=resumeLongTerm(force).catch(e=>{if(e.status===401)clearSession();throw e}).finally(()=>renewing=null);return renewing}
  async function startLongTerm(){await LumiLongTerm.start()}
  async function hasLongTermDevice(){return LumiLongTerm.hasDevice()}
  const isRemembered=()=>remembered;
  function setRemember(remember){if(longTerm)return;if(!remember){removeRemember();return}if(ready()&&sessionClient)storeToken(sessionClient,true)}
  function auth(clientId,callback,remember=false){
    if(!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {callback(new Error('Enter a valid Google OAuth web client ID.'));return}
    if(!globalThis.google?.accounts?.oauth2){callback(new Error('Google authorization is still loading. Try again.'));return}
    tokenClient=google.accounts.oauth2.initTokenClient({client_id:clientId,scope,callback:r=>{
      if(r.error||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope)){callback(new Error('Drive authorization was not completed.'));return}
      access=r.access_token;expires=Date.now()+Math.min(Number(r.expires_in||3600),3600)*1000;sessionClient=clientId;storeToken(clientId,remember);callback(null);
    },error_callback:()=>callback(new Error('Google sign-in did not complete.'))});
    tokenClient.requestAccessToken({prompt:'select_account'});
  }
  async function request(url,opts={}){
    if(!tokenReady()&&longTerm)await renewLongTerm();
    if(!tokenReady())throw Error('Connect your Google Drive first.');
    const send=()=>fetch(url,{...opts,headers:{...opts.headers,Authorization:'Bearer '+access},cache:'no-store',credentials:'omit'});
    let res=await send();if(res.status===401&&longTerm){access=null;expires=0;await renewLongTerm(true);if(!tokenReady())throw Error('Reconnect Google Drive.');res=await send()}
    if(res.status===401){clearSession();throw Error('Google Drive session ended. Reconnect to continue.')}
    if(!res.ok)throw Error('Google Drive request failed ('+res.status+').');
    return res.status===204?null:res.json();
  }
  async function locate(name){
    const q=new URLSearchParams({spaces:'appDataFolder',q:"name = '"+name+"' and trashed = false",fields:'files(id),nextPageToken',pageSize:'10'});
    const r=await request(base+'?'+q);if(r.nextPageToken||r.files?.length>1)throw Error('Duplicate history files found. No files were changed.');return r.files?.[0]?.id||null;
  }
  async function read(name){const id=await locate(name);return {id,data:id?await request(base+'/'+encodeURIComponent(id)+'?alt=media'):null}}
  async function write(name,data,id){
    const body=JSON.stringify(data);
    if(id)return request(upload+'/'+encodeURIComponent(id)+'?uploadType=media',{method:'PATCH',headers:{'Content-Type':'application/json'},body});
    const boundary='mycinema_'+crypto.randomUUID().replaceAll('-','');
    const metadata=JSON.stringify({name,parents:['appDataFolder'],mimeType:'application/json'});
    const multipart='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+metadata+'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n'+body+'\r\n--'+boundary+'--';
    return request(upload+'?uploadType=multipart',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body:multipart});
  }
  function valid(r){if(!r||!['movie','tv'].includes(r.type)||!Number.isSafeInteger(r.tmdb_id)||r.tmdb_id<=0)throw Error('Invalid title identifier.');let title=String(r.title||'').trim().slice(0,250),year=String(r.year||''),watched=r.watched===true,rating=r.rating==null?null:Number(r.rating);if(!title||year&&!/^\d{4}$/.test(year)||rating!==null&&(!Number.isInteger(rating)||rating<1||rating>10||!watched))throw Error('Invalid history record.');return {type:r.type,tmdb_id:r.tmdb_id,title,year,watched,rating}}
  function records(data){if(!data)return [];if(data.version!==1||!Array.isArray(data.records))throw Error('Unknown history format.');return data.records.map(valid)}
  const key=r=>r.type+':'+r.tmdb_id;
  function serial(fn){let next=queue.then(fn);queue=next.catch(()=>{});return next}
  async function saveWatchRecord(row){return serial(async()=>{let r=valid(row),{id,data}=await read(names.history),prior=records(data),old=prior.find(x=>key(x)===key(r));if(old?.watched&&!r.watched)return prior;let next=prior.filter(x=>key(x)!==key(r));next.push(r);await write(names.history,{version:1,records:next},id);return next})}
  async function changeWatchRecord(type,tmdbId,action){return serial(async()=>{if(!['movie','tv'].includes(type)||!Number.isSafeInteger(tmdbId)||tmdbId<=0||!['remove','watchlist'].includes(action))throw Error('Invalid watch action.');let {id,data}=await read(names.history),prior=records(data),wanted=type+':'+tmdbId,old=prior.find(x=>key(x)===wanted);if(!old)return prior;let next=action==='remove'?prior.filter(x=>key(x)!==wanted):prior.map(x=>key(x)===wanted?{...x,watched:false,rating:null}:x);await write(names.history,{version:1,records:next},id);return next})}
  function validNotInterested(row){let r=valid({...row,watched:false,rating:null}),poster=String(row.poster||'');return {type:r.type,tmdb_id:r.tmdb_id,title:r.title,year:r.year,poster:/^\/[A-Za-z0-9._-]+$/.test(poster)?poster:''}}
  function notInterestedRecords(data){if(!data)return [];if(data.version!==1||!Array.isArray(data.records))throw Error('Unknown Not Interested format.');return data.records.map(validNotInterested)}
  async function getNotInterested(){return notInterestedRecords((await read(names.notInterested)).data)}
  async function setNotInterested(row,hide=true){return serial(async()=>{let r=validNotInterested(row),{id,data}=await read(names.notInterested),prior=notInterestedRecords(data),next=prior.filter(x=>key(x)!==key(r));if(hide)next.push(r);if(!id&&!next.length)return next;await write(names.notInterested,{version:1,records:next},id);return next})}
  async function importHistory(data){let incoming=records(data);return serial(async()=>{let old=await read(names.history),map=new Map(records(old.data).map(r=>[key(r),r]));for(let r of incoming)if(!map.has(key(r)))map.set(key(r),r);let next=[...map.values()];if(next.length)await write(names.history,{version:1,records:next},old.id);return next})}
  const minutesRemaining=()=>tokenReady()?Math.max(0,Math.ceil((expires-Date.now())/60000)):0;
  async function getAccountDetails(){let r=await request('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)');return {displayName:String(r.user?.displayName||''),emailAddress:String(r.user?.emailAddress||''),photoLink:String(r.user?.photoLink||'')}}
  async function getWatchHistory(){return records((await read(names.history)).data)}
  async function getTmdbToken(){let {data}=await read(names.token);return data?.version===1&&typeof data.token==='string'?data.token:null}
  async function saveTmdbToken(token){if(!/^[A-Za-z0-9._~-]{80,2500}$/.test(token))throw Error('Expected the TMDB Read Access Token.');return serial(async()=>{let {id}=await read(names.token);await write(names.token,{version:1,token},id);return true})}
  async function clearTmdbToken(){return serial(async()=>{let id=await locate(names.token);if(id)await request(base+'/'+encodeURIComponent(id),{method:'DELETE'});return true})}
  // Personal search settings stay in the signed-in owner's appDataFolder.
  function normalizeWatchSearch(value){
    let raw=String(value||'').trim();if(!raw)return '';
    if(raw.length>600)throw Error('Search address is too long.');
    let u;try{u=new URL(raw)}catch{throw Error('Enter a valid HTTPS website address.')}
    if(u.protocol!=='https:'||!u.hostname||u.username||u.password||u.hash)throw Error('Use an HTTPS address without credentials or a fragment.');
    if(!raw.includes('{title}')&&!/%7Btitle%7D/i.test(raw))u.searchParams.set('s','{title}');
    const normalized=u.href.replace(/%7Btitle%7D/gi,'{title}');
    if((normalized.match(/\{title\}/g)||[]).length!==1||!Array.from(u.searchParams.values()).some(v=>v.includes('{title}')))throw Error('The search address must contain one {title} placeholder in its query.');
    return normalized;
  }
  async function getPersonalSearch(){let {data}=await read(names.personalSearch);if(!data)return '';if(data.version!==1||typeof data.template!=='string')throw Error('Unknown personal search settings.');return normalizeWatchSearch(data.template)}
  async function savePersonalSearch(value){let template=normalizeWatchSearch(value);return serial(async()=>{let {id}=await read(names.personalSearch);if(!template){if(id)await request(base+'/'+encodeURIComponent(id),{method:'DELETE'});return ''}await write(names.personalSearch,{version:1,template},id);return template})}
  async function disconnect(){if(await LumiLongTerm.hasDevice())await LumiLongTerm.disconnect();clearSession()}
  return {auth,ready,restored,isRemembered,setRemember,disconnect,minutesRemaining,isLongTerm,resumeLongTerm,startLongTerm,hasLongTermDevice,getAccountDetails,getWatchHistory,saveWatchRecord,changeWatchRecord,getNotInterested,setNotInterested,importHistory,getTmdbToken,saveTmdbToken,clearTmdbToken,normalizeWatchSearch,getPersonalSearch,savePersonalSearch};
})();
