'use strict';
const {LIST_QUERY,FEATURED_QUERY,DETAIL_QUERY,RECS_QUERY}=require('./catalogue-query.cjs');
const endpoint='https://graphql.anilist.co';
const known=new Set([LIST_QUERY,FEATURED_QUERY,DETAIL_QUERY,RECS_QUERY]);
const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const enums=v=>typeof v==='string'&&/^[A-Z_]{1,40}$/.test(v);
function validate(body){
 const {query,variables}=body||{};
 if(!known.has(query)||!variables||typeof variables!=='object'||Array.isArray(variables))return null;
 const cleaned={};
 if(query===DETAIL_QUERY||query===RECS_QUERY){
  if(Object.keys(variables).some(k=>k!=='id')||!integer(variables.id,1,2147483647))return null;
  return {query,variables:{id:variables.id},cacheable:true};
 }
 for(const key of Object.keys(variables).sort()){
  const v=variables[key];let ok=false;
  if(key==='page')ok=integer(v,1,10000);
  if(key==='perPage')ok=integer(v,1,24);
  if(key==='search')ok=typeof v==='string'&&v.length<=250;
  if(key==='sort')ok=Array.isArray(v)&&v.length>=1&&v.length<=3&&v.every(enums);
  if(['season','format','status'].includes(key))ok=enums(v);
  if(key==='seasonYear')ok=integer(v,1900,2200);
  if(key==='averageScore_greater')ok=integer(v,0,100);
  if(key==='genre_in')ok=Array.isArray(v)&&v.length<=5&&v.every(x=>typeof x==='string'&&x.length<=40);
  if(query===FEATURED_QUERY&&['startDate_greater','startDate_lesser'].includes(key))ok=integer(v,19000101,22001231);
  if(!ok)return null;cleaned[key]=v;
 }
 if(!integer(cleaned.perPage,1,24))return null;
 return {query,variables:cleaned,cacheable:!Object.hasOwn(cleaned,'search')};
}
function retryMs(value,now){
 if(!value)return 60000;
 const n=Number(value);
 if(Number.isFinite(n)&&n>=0)return Math.max(1000,n*1000);
 const d=Date.parse(value);return Number.isFinite(d)?Math.max(1000,d-now()):60000;
}
async function readLimited(response,max){
 const reader=response.body?.getReader();
 if(!reader)throw Error('Missing response');
 const chunks=[];let bytes=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>max){await reader.cancel();throw Error('Response too large');}chunks.push(Buffer.from(value));}
 }finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks,bytes).toString('utf8'));
}
function createCatalogue({fetcher=fetch,now=Date.now,ttlMs=120000,maxEntries=160,maxBytes=8*1024*1024,maxPending=6,timeoutMs=8000}={}){
 const cache=new Map(),pending=new Map();let cacheBytes=0,blockedUntil=0,hits=0,misses=0,joined=0;
 const fail=(status=503,retry=2)=>({status,retry,body:{error:'Anime listings are temporarily unavailable. Please try again.'}});
 function remove(key){const entry=cache.get(key);if(entry){cacheBytes-=entry.bytes;cache.delete(key);}}
 function store(key,result,ttl){
  const bytes=Buffer.byteLength(JSON.stringify(result));if(bytes>maxBytes||ttl<=0)return;
  remove(key);
  while(cache.size>=maxEntries||cacheBytes+bytes>maxBytes)remove(cache.keys().next().value);
  cache.set(key,{result,bytes,expires:now()+ttl});cacheBytes+=bytes;
 }
 async function lookup(body){
  const request=validate(body);if(!request)return {status:400,body:{error:'Could not load these titles. Please try again.'}};
  const {query,variables,cacheable}=request,key=JSON.stringify([query,variables]);
  const entry=cacheable?cache.get(key):null;
  if(entry?.expires>now()){cache.delete(key);cache.set(key,entry);hits++;return {...entry.result,maxAge:Math.floor((entry.expires-now())/1000)};}
  if(entry)remove(key);
  if(pending.has(key)){joined++;return pending.get(key);}
  if(blockedUntil>now())return fail(429,Math.max(1,Math.ceil((blockedUntil-now())/1000)));
  if(pending.size>=maxPending)return fail();
  misses++;
  const task=(async()=>{
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
   try{
    const response=await fetcher(endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({query,variables}),signal:controller.signal});
    if(response.status===429){blockedUntil=Math.max(blockedUntil,now()+retryMs(response.headers.get('retry-after'),now));await response.body?.cancel();return fail(429,Math.max(1,Math.ceil((blockedUntil-now())/1000)));}
    if(!response.ok){await response.body?.cancel();return fail(response.status>=500?503:502);}
    const json=await readLimited(response,2*1024*1024);
    if(!json.data||json.errors?.length)return fail(502);
    const data=json.data;
    // Keep the same non-adult catalogue constraint for nested recommendations too.
    const allowed=m=>m&&m.isAdult!==true&&(!m.type||m.type==='ANIME');
    if(Array.isArray(data.Page?.media))data.Page.media=data.Page.media.filter(allowed);
    else if(data.Media&&allowed(data.Media)){
     if(Array.isArray(data.Media.relations?.edges))data.Media.relations.edges=data.Media.relations.edges.filter(e=>allowed(e.node));
     if(Array.isArray(data.Media.recommendations?.nodes))data.Media.recommendations.nodes=data.Media.recommendations.nodes.filter(n=>allowed(n.mediaRecommendation));
    }else if(data.Media)data.Media=null;
    const result={status:200,body:{data},maxAge:0};
    const control=response.headers.get('cache-control')||'',age=control.match(/(?:^|,)\s*(?:s-maxage|max-age)=(\d+)/i);
    // Only public non-search metadata. Respect upstream cache restrictions.
    if(cacheable&&!/\b(?:private|no-store|no-cache)\b/i.test(control)&&!response.headers.has('set-cookie')){
     const maxAge=age?Math.min(ttlMs,Math.max(0,Number(age[1])*1000-(Number(response.headers.get('age'))||0)*1000)):ttlMs;
     result.maxAge=Math.floor(maxAge/1000);store(key,result,maxAge);
    }
    return result;
   }catch{return fail();}finally{clearTimeout(timer);}
  })().finally(()=>pending.delete(key));
  pending.set(key,task);return task;
 }
 return {lookup,stats:()=>({hits,misses,joined,entries:cache.size,bytes:cacheBytes,pending:pending.size})};
}
module.exports={createCatalogue,validate};
