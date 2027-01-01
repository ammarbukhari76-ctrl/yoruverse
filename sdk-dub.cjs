'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

const TTL=10*60*1000;
const MAX_CATALOGS=150;
function error(status,message){return Object.assign(new Error(message),{status});}
function norm(value){return String(value??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
function asArray(value){return Array.isArray(value)?value:[];}
function validId(value){return typeof value==='string'&&value.length>0&&value.length<=500;}
function isDub(entry){return asArray(entry?.availableLanguages).includes('dub');}
function browserUrl(value){
 if(typeof value!=='string'||value.length>8192)return null;
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
function streamsFrom(result){
 if(result?.type!=='video')return [];
 const sources=[];
 for(const s of asArray(result.streams)){
  // Missing language is not proof of DUB. Do not replay SUB as DUB.
  if(s?.language!=='dub'||typeof s.isHLS!=='boolean')continue;
  // A browser must be able to play the original URL normally. No header
  // injection, video proxy, access-control workarounds or URL reconstruction.
  if(s.headers!=null&&(typeof s.headers!=='object'||Object.keys(s.headers).length))continue;
  const url=browserUrl(s.sourceUrl);
  if(!url||sources.some(x=>x.url===url))continue;
  if(!s.isHLS&&!/\.mp4(?:[?#]|$)/i.test(url))continue;
  const resolution=Number(String(s.quality||'').replace(/p$/,''));
  sources.push({url,type:s.isHLS?'hls':'mp4',resolution:[1080,720,480,360].includes(resolution)?resolution:null});
 }
 return sources.sort((a,b)=>(b.resolution||0)-(a.resolution||0)).slice(0,2).map((s,i)=>({...s,label:'HD-'+(i+1)}));
}
async function bounded(fn,timeoutMs){
 const controller=new AbortController();
 let timer;
 try{return await Promise.race([
  Promise.resolve().then(()=>fn({signal:controller.signal,strictEpisodeMatching:true,episodeAbsoluteMatching:'never'})),
  new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(error(504,'English DUB provider timed out. Try again later.'));},timeoutMs);})
 ]);}finally{clearTimeout(timer);}
}
function createDubAdapter({provider,timeoutMs=12000,now=Date.now}={}){
 const catalogs=new Map(),byTitle=new Map(),pending=new Map(),pendingWatch=new Map();
 function prune(){
  for(const [id,c] of catalogs)if(c.expires<=now()){catalogs.delete(id);if(byTitle.get(c.key)===id)byTitle.delete(c.key);}
  while(catalogs.size>=MAX_CATALOGS){const [id,c]=catalogs.entries().next().value;catalogs.delete(id);if(byTitle.get(c.key)===id)byTitle.delete(c.key);}
 }
 function requireProvider(){if(!provider)throw error(503,'No authorized English DUB source is configured. See DUB_PLAYBACK_DIAGNOSTICS.md.');}
 async function episodes(body){
  requireProvider();
  const animeId=String(body?.animeId??'');
  if(!/^\d{1,10}$/.test(animeId))throw error(400,'A valid AniList ID is required.');
  const titles=[body?.title,...asArray(body?.aliases).slice(0,5)].filter(v=>typeof v==='string'&&v.length<=250&&norm(v));
  const names=new Set(titles.map(norm)),year=Number(body?.year)||null;
  if(!names.size)throw error(400,'A title is required.');
  const key=JSON.stringify([animeId,[...names].sort(),year]);
  prune();
  const cached=catalogs.get(byTitle.get(key));
  if(cached)return cached.result;
  if(pending.has(key))return pending.get(key);
  const work=bounded(async opts=>{
   let id;
   if(typeof provider.lookupByMapping==='function'){
    const found=await provider.lookupByMapping({anilist:Number(animeId)},opts);
    if(validId(found))id=found;
   }
   if(!id){
    if(provider.exactMappingOnly)throw error(404,'No authorized English DUB catalogue entry exists for this AniList ID.');
    const matches=new Map();
    for(const title of [...new Set(titles)].slice(0,3)){
     const rows=await provider.search(title,opts);
     for(const item of asArray(rows)){
      if(!validId(item?.id)||item.catalogType!=='ANIME'||!isDub(item)||!names.has(norm(item.title)))continue;
      // When searching by title, reject year mismatches and unknown years.
      // Providers with exact IDs can use lookupByMapping above instead.
      if(year&&Number(item.year)!==year)continue;
      matches.set(item.id,item);
     }
    }
    if(matches.size!==1)throw error(404,matches.size?'Multiple English DUB titles match. An exact AniList mapping is required.':'No verified English DUB title was found.');
    id=matches.keys().next().value;
   }
   const units=await provider.fetchContentUnits(id,opts);
   const valid=new Map(),duplicates=new Set();
   for(const u of asArray(units)){
    const number=Number(u?.number);
    if(!validId(u?.id)||!isDub(u)||!Number.isFinite(number)||number<=0)continue;
    if(valid.has(number)){duplicates.add(number);continue;}
    valid.set(number,{id:u.id,number,title:typeof u.title==='string'?u.title.slice(0,250):'Episode '+number});
   }
   for(const n of duplicates)valid.delete(n);
   if(!valid.size)throw error(404,'No verified English DUB episodes are available for this title.');
   if(opts.signal.aborted)throw error(504,'English DUB provider timed out.');
   const catalogId=crypto.randomUUID();
   const result={catalogId,episodes:[...valid.values()].sort((a,b)=>a.number-b.number).map(u=>({id:String(u.number),number:u.number,title:u.title,provider:'anime-sdk',audio:'dub'}))};
   prune();catalogs.set(catalogId,{expires:now()+TTL,key,valid,result});byTitle.set(key,catalogId);
   return result;
  },timeoutMs).finally(()=>pending.delete(key));
  pending.set(key,work);
  return work;
 }
 async function watch(body){
  requireProvider();
  const catalog=catalogs.get(body?.catalogId);
  if(!catalog||catalog.expires<=now())throw error(410,'DUB episode list expired. Refresh the DUB list.');
  const unit=catalog.valid.get(Number(body?.episode));
  if(!unit)throw error(404,'This exact English DUB episode is unavailable.');
  const key=JSON.stringify([body.catalogId,unit.number]);
  if(pendingWatch.has(key))return pendingWatch.get(key);
  const work=bounded(async opts=>{
   const result=await provider.resolveStream(unit.id,'dub',opts);
   const streams=streamsFrom(result);
   if(!streams.length)throw error(404,'No verified browser-compatible English DUB stream was returned. The provider may require an official player.');
   return {audio:'dub',streams};
  },timeoutMs).finally(()=>pendingWatch.delete(key));
  pendingWatch.set(key,work);
  return work;
 }
 return {episodes,watch};
}
// Use the actual SDK BaseProvider contract for an operator-supplied catalogue
// of media they own or have permission to stream. There is no built-in scraper
// and the file contains no video URLs by default.
function createCatalogProvider(sdk,file){
 const {BaseProvider,HttpClient,FetchTransport}=sdk;
 if(!fs.existsSync(file))return null;
 class AuthorizedCatalog extends BaseProvider{
  id='yoru-authorized';supportedTypes=['ANIME'];exactMappingOnly=true;
  constructor(){super(new HttpClient({transport:new FetchTransport(),timeoutMs:10000,retry:false}));}
  rows(){const data=JSON.parse(fs.readFileSync(file,'utf8'));return asArray(data.titles);}
  async lookupByMapping(mapping){
   const matches=this.rows().filter(r=>String(r.animeId)===String(mapping.anilist)&&r.authorized===true);
   return matches.length===1?this.id+':'+String(mapping.anilist):null;
  }
  async searchRaw(title){
   return this.rows().filter(r=>r.authorized===true&&norm(r.title)===norm(title)).map(r=>({id:String(r.animeId),title:r.title,year:r.year,catalogType:'ANIME',providerId:this.id,availableLanguages:['dub']}));
  }
  async fetchContentUnitsRaw(raw){
   const r=this.rows().find(r=>r.authorized===true&&String(r.animeId)===raw);
   return asArray(r?.episodes).filter(ep=>ep.audio==='dub').map(ep=>({id:raw+'/'+ep.number,number:ep.number,title:ep.title||'Episode '+ep.number,availableLanguages:['dub']}));
  }
  async resolveStreamRaw(raw,language){
   if(language!=='dub')return {type:'video',streams:[]};
   const [id,number]=raw.split('/');
   const r=this.rows().find(r=>r.authorized===true&&String(r.animeId)===id);
   const ep=asArray(r?.episodes).find(e=>e.audio==='dub'&&Number(e.number)===Number(number));
   return {type:'video',streams:asArray(ep?.streams).filter(s=>s.language==='dub')};
  }
 }
 return new AuthorizedCatalog();
}
function loadProvider({root=__dirname,env=process.env}={}){
 const catalogPath=path.resolve(root,env.DUB_CATALOG_FILE||'dub-catalog.json');
 if(!env.DUB_PROVIDER_MODULE&&!fs.existsSync(catalogPath))return null;
 const sdk=require('anime-sdk');
 if(env.DUB_PROVIDER_MODULE){
  // Local, trusted module only. Never load a module or URL from a web request.
  const factory=require(path.resolve(root,env.DUB_PROVIDER_MODULE));
  if(typeof factory!=='function')throw Error('DUB_PROVIDER_MODULE must export a provider factory.');
  const provider=factory(sdk);
  if(!provider||!['search','fetchContentUnits','resolveStream'].every(k=>typeof provider[k]==='function'))throw Error('Invalid SDK provider module.');
  return provider;
 }
 return createCatalogProvider(sdk,catalogPath);
}
function registerSdkDub(app,{provider,log=console.warn}={}){
 if(provider===undefined){
  try{provider=loadProvider();}
  catch{log('DUB adapter could not initialize. Check SDK installation and authorized provider configuration.');provider=null;}
 }
 const adapter=createDubAdapter({provider});
 for(const route of ['episodes','watch'])app.post('/api/dub/'+route,async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{res.json(await adapter[route](req.body));}
  catch(e){
   const status=Number.isInteger(e?.status)&&e.status>=400&&e.status<600?e.status:502;
   const messages={400:'Unable to open this episode. Please choose the title again.',404:'English DUB is not available for this title or episode.',410:'DUB episode list expired. Please reload the episode list.'};
   log('DUB '+route+' failed (HTTP '+status+').');
   res.status(status).json({error:messages[status]||'English DUB is temporarily unavailable. Please try again.'});
  }
 });
}
module.exports={createDubAdapter,createCatalogProvider,registerSdkDub,streamsFrom,loadProvider};
