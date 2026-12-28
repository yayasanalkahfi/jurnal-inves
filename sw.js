const CACHE_NAME="jurnal-investasi-v20261229-10";
self.addEventListener("install",e=>{self.skipWaiting();e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("jurnal-investasi-")&&k!==CACHE_NAME).map(k=>caches.delete(k)))))});
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=="GET"||u.origin!==location.origin)return;
 if(e.request.destination!=="document"&&!/\.(html|css|js)$/.test(u.pathname))return;
 e.respondWith(fetch(e.request,{cache:"no-store"}).catch(()=>caches.match(e.request)));
});
