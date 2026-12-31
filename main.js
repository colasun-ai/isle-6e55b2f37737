const cfg = {"salt":"JQOxRr+5/gkjU4Cl16RszQ==","rounds":650000,"wrapped":"wh4yIAD2XYRdJq9LJ6dh/0rgidyg3RzK7+Fp0rRAENC8DgO3Hfkl5lF1nWHPWt00E0JT9G9cApqtf0Au","space":"51541d637be7aa4517a1ed1dd88bf47f","entry":"330a6b1c074d44287aeccbcbe8071e77.bin"};
const $=q=>document.querySelector(q);
const input=$('#pass'), go=$('#go'), remember=$('#remember'), message=$('#result');
const gate=$('#gate'), root=$('#inside'), veil=$('#veil');
const bytes=s=>new TextEncoder().encode(s);
const text=a=>new TextDecoder().decode(a);
const b64=s=>Uint8Array.from(atob(s),n=>n.charCodeAt(0));
const dbName='private-'+cfg.space, lockName=dbName+'-epoch';
const bus=typeof BroadcastChannel==='function'?new BroadcastChannel(dbName):null;
let key, db, mounted=false, trusted=false, epoch, locking=false, ticket=0;
let workerReady=false;
const seen=new Set(), urls=new Set();
const timeout=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
const revision=()=>{try{return localStorage.getItem(lockName)||'0'}catch{return '0'}};
function connect(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(dbName,1);
    req.onupgradeneeded=()=>req.result.createObjectStore('data');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=req.onblocked=()=>reject(Error('storage'));
  });
}
function store(name,action='get',value){
  return new Promise((resolve,reject)=>{
    if(!db)return reject(Error('storage'));
    const tx=db.transaction('data',action==='get'?'readonly':'readwrite');
    const s=tx.objectStore('data');
    const req=action==='put'?s.put(value,name):s[action](name);
    tx.oncomplete=()=>resolve(req.result);
    tx.onerror=tx.onabort=()=>reject(Error('storage'));
  });
}
async function open(k,tag,data){
  const a=new Uint8Array(data);
  return crypto.subtle.decrypt({name:'AES-GCM',iv:a.slice(0,12),additionalData:bytes(tag)},k,a.subarray(12));
}
async function derive(p){
  const buf=bytes(p.toUpperCase().replace(/[\s-]/g,''));
  const material=await crypto.subtle.importKey('raw',buf,'PBKDF2',false,['deriveKey']);
  buf.fill(0);
  const wk=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:b64(cfg.salt),iterations:cfg.rounds},material,{name:'AES-GCM',length:256},false,['decrypt']);
  let secret;
  try{secret=new Uint8Array(await open(wk,'access-v1',b64(cfg.wrapped)))}
  catch{throw Error('invalid')}
  try{return await crypto.subtle.importKey('raw',secret,'AES-GCM',false,['decrypt','encrypt'])}
  finally{secret.fill(0)}
}
async function save(name,value){
  if(locking||!key)throw Error('closed');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes('data:'+name)},key,bytes(JSON.stringify(value)));
  const buf=new Uint8Array(data.byteLength+12);
  buf.set(iv);buf.set(new Uint8Array(data),12);
  await store('v:'+name,'put',buf.buffer);
}
async function load(name){
  if(!db)return;
  const data=await store('v:'+name);
  if(data)return JSON.parse(text(await open(key,'data:'+name,data)));
}
async function block(name){
  if(!/^[a-f0-9]{32}\.bin$/.test(name))throw Error('bad identifier');
  async function body(data){
    const out=await open(key,'blob:'+name,data);
    const n=new DataView(out).getUint32(0);
    if(n>out.byteLength-4)throw Error('format');
    return new Uint8Array(out,4,n);
  }
  const cached=await store('b:'+name).catch(()=>null);
  if(cached){
    try{const decoded=await body(cached);seen.add(name);return decoded}catch{}
  }
  const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),name===cfg.entry?45000:100000);
  try{
    const res=await fetch('./'+name,{cache:'no-store',redirect:'error',signal:ctrl.signal});
    if(!res.ok||res.headers.get('Content-Type')?.includes('text/html'))throw Error('network');
    const data=await res.arrayBuffer();
    const decoded=await body(data);
    if(db)try{await store('b:'+name,'put',data);seen.add(name)}catch{}
    return decoded;
  }finally{clearTimeout(timer)}
}
const inFlight=new Map();
function getBlock(name){
  if(!inFlight.has(name))inFlight.set(name,block(name).catch(async error=>{
    if(!navigator.onLine||locking||!key)throw error;
    await timeout(900);
    if(locking||!key)throw error;
    return block(name);
  }).finally(()=>inFlight.delete(name)));
  return inFlight.get(name);
}
function urlFor(data,type){
  if(locking)throw Error('closed');
  const url=URL.createObjectURL(new Blob([data],{type}));
  urls.add(url);return url;
}
function revoke(url){if(urls.delete(url))URL.revokeObjectURL(url)}
function blind(){veil.hidden=false}
function collapse(){
  blind();key=null;mounted=false;
  root.hidden=true;
  root.replaceChildren();document.querySelector('#innerStyle')?.remove();
  for(const url of urls)revoke(url);
}
function restart(){collapse();location.replace(new URL('./',location.href).href)}
async function forget(){
  if(locking)return;
  locking=true;blind();
  const change=crypto.randomUUID();
  let disabled=false;
  try{localStorage.setItem(lockName,change);disabled=true}catch{}
  if(db)try{await store('k','delete');disabled=true}catch{}
  if(!disabled&&trusted){
    locking=false;veil.hidden=true;throw Error('storage');
  }
  bus?.postMessage('lock');restart();
}
function checkEpoch(){
  if(locking)return;
  if((mounted||key)&&epoch!==revision()){restart();return}
  veil.hidden=document.visibilityState!=='hidden';
}
if(bus)bus.onmessage=e=>{if(e.data==='lock'&&!locking){ticket++;if(mounted||key)restart()}};
window.addEventListener('storage',e=>{if(e.key===lockName||e.key===null)checkEpoch()});
window.addEventListener('pagehide',blind);
window.addEventListener('pageshow',checkEpoch);
document.addEventListener('visibilitychange',checkEpoch);
async function start(k,shouldRemember,auto=false){
  const token=++ticket;epoch=revision();key=k;
  const data=JSON.parse(text(await getBlock(cfg.entry)));
  const bundle=urlFor(data.code,'text/javascript');
  let app;
  try{app=await import(bundle)}finally{revoke(bundle)}
  if(token!==ticket||epoch!==revision())throw Error('closed');
  if(shouldRemember&&db){
    try{
      if(!auto)await store('k','put',{key:k,epoch});
      const copy=await store('k');
      trusted=!!copy?.key&&!copy.key.extractable&&copy.epoch===epoch;
    }catch{trusted=false}
  }else if(db){await store('k','delete')}
  const styles=document.createElement('style');styles.id='innerStyle';styles.textContent=data.styles;document.head.append(styles);
  if(token!==ticket||epoch!==revision())throw Error('closed');
  gate.hidden=true;root.hidden=false;mounted=true;
  await app.default({
    root,album:data.album,save,load,forget,trusted,storage:!!db,
    ready:()=>workerReady,cached:name=>seen.has(name),
    warm:async name=>{if(!seen.has(name))await getBlock(name);return seen.has(name)},
    getURL:async name=>urlFor(await getBlock(name),'image/jpeg'),revoke
  });
}
function recover(err){
  const msg=err?.message==='invalid'?'密码不正确，请重试':'暂时无法打开，请检查网络后重试';
  key=null;mounted=false;trusted=false;
  if(!root.hidden){restart();return}
  go.disabled=false;go.firstElementChild.textContent='解锁';
  message.textContent=msg;
}
$('#peek').onclick=()=>{
  const show=input.type==='password';
  input.type=show?'text':'password';
  $('#peek').classList.toggle('opened',show);
  $('#peek').setAttribute('aria-label',show?'隐藏密码':'显示密码');
};
$('#verify').addEventListener('submit',async e=>{
  e.preventDefault();
  if(go.disabled||!input.value)return;
  go.disabled=true;message.textContent='';go.firstElementChild.textContent='正在解锁';
  const k=derive(input.value);
  input.value='';if(input.type==='text')$('#peek').click();input.blur();
  if(remember.checked)navigator.storage?.persist?.().catch(()=>{});
  try{await start(await k,remember.checked)}
  catch(err){await timeout(250);recover(err)}
});
async function boot(){
  if(window.self!==window.top){message.textContent='请在 Safari 中单独打开';return}
  if(!window.isSecureContext||!crypto?.subtle){message.textContent='请在安全连接中打开';return}
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready).then(()=>{workerReady=true}).catch(()=>{});
  }
  db=await Promise.race([connect().catch(()=>null),timeout(4000)]);
  if(!db){remember.checked=false;remember.disabled=true;message.textContent='本机存储不可用，仅本次解锁'}
  const saved=db&&await store('k').catch(()=>null);
  if(saved?.key&&saved.epoch===revision()&&!saved.key.extractable){
    try{await start(saved.key,true,true);return}catch(err){recover(err)}
  }
  go.disabled=false;
}
boot().catch(recover);
