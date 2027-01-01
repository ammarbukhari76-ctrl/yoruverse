'use strict';
// Hosted deployments support an operator-authorized media backend implementing
// the site's existing API contract. No scraping, video proxy or bypass is added.
const DEFAULT_ERROR='Episodes are temporarily unavailable. Please try again.';
function createHostedMedia({base=process.env.YORUVERSE_AUTHORIZED_API_URL,fetcher=globalThis.fetch,timeoutMs=12000}={}){
 let origin=null;
 try{
  const url=new URL(base);
  if(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname==='/')origin=url.origin;
 }catch{}
 const unavailable=(res)=>res.status(503).set('Cache-Control','no-store').json({error:DEFAULT_ERROR});
 const allowed=(method,p)=>{
  const path=p.split('?')[0];
  return (method==='GET'&&(path==='/api/health'||/^\/api\/anivexa\/(?:episodes|watch)\//.test(path)))||
   (method==='POST'&&/^\/api\/dub\/(?:episodes|watch)$/.test(path));
 };
 async function check(){
  if(!origin)return {ok:false};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3000);
  try{
   const r=await fetcher(origin+'/api/health',{signal:controller.signal,redirect:'error',headers:{Accept:'application/json'}});
   if(!r.ok){await r.body?.cancel();return {ok:false};}
   const data=await r.json();return {ok:data?.ok===true};
  }catch{return {ok:false};}finally{clearTimeout(timer);}
 }
 async function handle(req,res){
  if(!origin)return unavailable(res);
  // Only the existing application paths, never a caller-selected host or
  // a generic open proxy. Do not send visitor cookies or credentials.
  const requestPath=req.originalUrl;
  if(!allowed(req.method,requestPath))return res.status(404).json({error:'Not found'});
  const target=new URL(requestPath,origin);
  if(target.origin!==origin||!allowed(req.method,target.pathname+target.search))return res.status(404).json({error:'Not found'});
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  const close=()=>{if(!res.writableFinished)controller.abort()};
  res.once('close',close);
  try{
   const headers={Accept:'application/json'};
   const init={method:req.method,headers,signal:controller.signal,redirect:'error'};
   if(req.method==='POST'){headers['Content-Type']='application/json';init.body=JSON.stringify(req.body||{});}
   const response=await fetcher(target.href,init);
   // No video bytes forwarded. Accept only bounded JSON responses.
   if(!response.ok){
    await response.body?.cancel();
    const status=response.status>=400&&response.status<600?response.status:502;
    const retry=response.headers.get('Retry-After');
    if(retry&&/^\d{1,8}$/.test(retry))res.set('Retry-After',retry);
    const error=status===410?'DUB episode list expired. Please reload the episode list.':DEFAULT_ERROR;
    return res.status(status).set('Cache-Control','no-store').json({error});
   }
   if(!/application\/(?:[\w.+-]*\+)?json/i.test(response.headers.get('Content-Type')||'')){await response.body?.cancel();return unavailable(res);}
   const reader=response.body?.getReader();if(!reader)return unavailable(res);
   let size=0;const chunks=[];
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2*1024*1024){await reader.cancel();return unavailable(res);}chunks.push(Buffer.from(value));}}
   finally{reader.releaseLock();}
   const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   return res.status(response.status).set('Cache-Control','no-store').json(data);
  }catch{if(!res.destroyed&&!res.headersSent)return unavailable(res);}
  finally{clearTimeout(timer);res.off('close',close);}
 }
 return {configured:Boolean(origin),check,handle};
}
module.exports={createHostedMedia};
