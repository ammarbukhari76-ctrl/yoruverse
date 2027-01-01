const CACHE='yoruverse-prism-official-v9';
const SHELL=['./','./index.html','./browse.html','./schedule.html','./my-list.html','./history.html','./profile.html','./settings.html','./about.html','./help.html','./privacy.html','./terms.html','./community.html','./detail.html','./watch.html','./offline.html','./assets/styles.css','./assets/motion.css','./assets/prism.css','./assets/final.css','./assets/cinema.css','./assets/artwork.css','./assets/player-ui.js','./assets/motion.js','./assets/hero-night.webp','./assets/fonts/manrope.woff2','./assets/fonts/space-grotesk.woff2','./assets/app.js','./assets/config.js','./assets/icon.svg','./manifest.webmanifest'];
const known=new Set(SHELL.map(p=>new URL(p,self.registration.scope).pathname));
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('yoruverse-prism-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin||url.pathname.endsWith('/sw.js')||url.pathname.startsWith('/api/')||!known.has(url.pathname)||req.headers.has('Range'))return;
 const key=new URL(url.pathname,url.origin).href;
 if(req.mode==='navigate'){
  event.respondWith(fetch(req).then(async res=>{if(res.ok&&res.headers.get('content-type')?.includes('text/html')){const copy=res.clone();try{await(await caches.open(CACHE)).put(key,copy)}catch{}}return res}).catch(async()=>await caches.match(key)||await caches.match('./offline.html')));return;
 }
 event.respondWith((async()=>{try{
  const res=await fetch(req);if(res.ok&&res.type!=='opaque'){const copy=res.clone();try{await(await caches.open(CACHE)).put(key,copy)}catch{}}return res;
 }catch{const cached=await caches.match(key);return cached||new Response('',{status:503});}})());
});
