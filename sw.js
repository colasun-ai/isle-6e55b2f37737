const prefix='shell-'+self.registration.scope+'-';
const version=prefix+'1aaa6e4a085a4b048468';
const here=self.registration.scope;
const list=['./','./base.css','./main.js','./a180.png','./a192.png','./a512.png','./manifest.webmanifest'].map(s=>new URL(s,here).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  await Promise.all(list.map(async url=>{
    const r=await fetch(url,{cache:'reload',credentials:'same-origin',redirect:'error'});
    if(!r.ok)throw Error('failed');
    const textType=r.headers.get('content-type')||'';
    if(url===here){
      if(!(await r.clone().text()).includes('id="verify"'))throw Error('unexpected page');
    }else if(textType.includes('text/html'))throw Error('unexpected page');
    if(url.endsWith('/main.js')&&!(await r.clone().text()).includes('330a6b1c074d44287aeccbcbe8071e77.bin'))throw Error('unexpected version');
    await cache.put(url,r);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await Promise.all((await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==version).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||!list.includes(req.url))return;
  event.respondWith((async()=> (await (await caches.open(version)).match(req.url))||fetch(req))());
});
