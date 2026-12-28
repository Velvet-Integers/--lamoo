// Restrict isolation to the proof desk. No cached page responses and no change to the main app.
self.addEventListener('install',()=>self.skipWaiting())
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 if(u.origin!==location.origin||(!u.pathname.startsWith('/lean-check/')&&u.pathname!=='/proof-assets/lean.js'))return
 e.respondWith(fetch(e.request).then(r=>{
   const h=new Headers(r.headers)
   h.set('Cross-Origin-Opener-Policy','same-origin')
   h.set('Cross-Origin-Embedder-Policy','require-corp')
   h.delete('content-length');h.delete('content-encoding')
   return new Response(r.body,{status:r.status,statusText:r.statusText,headers:h})
 }))
})
