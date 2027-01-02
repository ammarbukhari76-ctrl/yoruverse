'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),crypto=require('node:crypto');
function setting(name,fallback,min,max,env=process.env){
 const n=Number(env[name]);return Number.isFinite(n)&&Number.isInteger(n)&&n>=min&&n<=max?n:fallback;
}
// Bounded token buckets and request admission. No user identity or IP is logged.
function trafficGuard({rate=180,burst=45,maxActive=48,maxClients=4096,now=Date.now}={}){
 const clients=new Map();let active=0,accepted=0,rejected=0,limited=0;
 const busy=(res,status,wait,message)=>{res.set('Cache-Control','no-store');res.set('Retry-After',String(wait));return res.status(status).json({error:message})};
 function middleware(req,res,next){
  if(req.method==='OPTIONS')return next();
  // Express req.ip only honors forwarded headers when the operator explicitly configures trust proxy.
  const key=req.ip||req.socket.remoteAddress||'unknown',time=now();
  let row=clients.get(key);
  if(!row){
   if(clients.size>=maxClients){
    for(const [k,v] of clients){if(time-v.time>=600000)clients.delete(k);if(clients.size<maxClients)break;}
    if(clients.size>=maxClients){limited++;return busy(res,429,60,'Too many requests. Please try again in a moment.');}
   }
   row={tokens:burst,time};
  }
  row.tokens=Math.min(burst,row.tokens+Math.max(0,time-row.time)*rate/60000);row.time=time;clients.set(key,row);
  if(row.tokens<1){limited++;return busy(res,429,Math.max(1,Math.ceil((1-row.tokens)*60/rate)),'Too many requests. Please try again in a moment.');}
  row.tokens--;
  if(active>=maxActive){rejected++;return busy(res,503,2,'YoruVerse is busy right now. Please try again shortly.');}
  active++;accepted++;let released=false;
  const release=()=>{if(!released){released=true;active--;}};
  res.once('finish',release);res.once('close',release);
  next();
 }
 return {middleware,stats:()=>({active,accepted,rejected,limited,clients:clients.size})};
}
// Precompress only the fixed, public text assets. Never compress or cache video,
// API responses, configurations, operator files or per-user data.
function createPublicAssets(root,pages){
 const files=new Map(),allow=new Map();
 for(const page of pages){allow.set('/'+page+'.html',page+'.html');allow.set('/'+page,page+'.html');}
 allow.set('/','index.html');allow.set('/manifest.webmanifest','manifest.webmanifest');allow.set('/sw.js','sw.js');
 for(const file of fs.readdirSync(path.join(root,'assets')))if(/\.(?:css|js|svg)$/.test(file))allow.set('/assets/'+file,'assets/'+file);
 const byFile=new Map();
 for(const [url,relative] of allow){
  if(!byFile.has(relative)){
   const src=fs.readFileSync(path.join(root,relative));
   const html=relative.endsWith('.html'),cache=html||relative==='sw.js'||relative.endsWith('config.js')?'no-cache':'public, max-age=300, must-revalidate';
   const type=html?'text/html; charset=utf-8':relative.endsWith('.css')?'text/css; charset=utf-8':relative.endsWith('.js')?'application/javascript; charset=utf-8':relative.endsWith('.svg')?'image/svg+xml':'application/manifest+json';
   const variants={identity:src};
   if(src.length>1024){
    variants.br=zlib.brotliCompressSync(src,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:4}});
    variants.gzip=zlib.gzipSync(src,{level:6});
   }
   byFile.set(relative,{type,cache,variants,etags:Object.fromEntries(Object.entries(variants).map(([e,b])=>[e,'"'+crypto.createHash('sha256').update(b).digest('base64url')+'"']))});
  }
  files.set(url,byFile.get(relative));
 }
 return (req,res,next)=>{
  if((req.method!=='GET'&&req.method!=='HEAD')||req.headers.range)return next();
  const file=files.get(req.path);if(!file)return next();
  const encoding=req.acceptsEncodings(...Object.keys(file.variants).sort((a,b)=>a==='br'?-1:b==='br'?1:a==='gzip'?-1:b==='gzip'?1:0));
  if(!encoding)return res.status(406).end();
  res.vary('Accept-Encoding');res.set('Cache-Control',file.cache);res.type(file.type);res.set('ETag',file.etags[encoding]);
  if(encoding!=='identity')res.set('Content-Encoding',encoding);
  if(req.fresh)return res.status(304).end();
  res.set('Content-Length',String(file.variants[encoding].length));
  return res.end(req.method==='HEAD'?undefined:file.variants[encoding]);
 };
}
module.exports={setting,trafficGuard,createPublicAssets};
