/* Cache only the public app shell, never user data, Google responses or TMDB requests. */
const CACHE='my-cinema-shell-v58';
const ASSETS=['./','./index.html','./privacy.html','./terms.html','./drive.js','./long-term.js','./config.js','./manifest.webmanifest','./lumi-icon-v38-192.png','./lumi-icon-v38-512.png','./lumi-icon-v38-maskable.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('my-cinema-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{let u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin||u.search||e.request.headers.has('Authorization'))return;let allowed=ASSETS.map(v=>new URL(v,self.registration.scope).href);if(!allowed.includes(u.href))return;e.respondWith(fetch(e.request).then(r=>{if(r.ok&&r.type==='basic'){let clone=r.clone();caches.open(CACHE).then(c=>c.put(e.request,clone))}return r}).catch(()=>caches.match(e.request)))});
