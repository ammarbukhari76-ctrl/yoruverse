'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
for(const kind of ['mp4','hls'])test('SUB uses Anivexa; SDK DUB '+kind+' failover stays below player',async()=>{
 const dubUrl=n=>'https://media.example.invalid/dub-'+n+(kind==='hls'?'.m3u8':'.mp4');
 const ids={},requests=[],media=[],store=new Map();
 class Element extends EventTarget{
  constructor(){super();this.dataset={};this.style={};this.classList={toggle(){},remove(){}};this.children=[];this.paused=true;this.textTracks=[];this.hidden=false;}
  set innerHTML(html){
   this.children=[];
   for(const [,id] of html.matchAll(/id="(\w+)"/g)){const el=new Element();el.id=id;ids[id]=el;this.children.push(el);}
   for(const [,name] of html.matchAll(/data-lang="([^"]+)"/g)){const el=new Element();el.dataset.lang=name;this.children.push(el);}
   for(const [,idx] of html.matchAll(/data-hd-index="(\d+)"/g)){const el=new Element();el.dataset.hdIndex=idx;this.children.push(el);}
   for(const [,idx] of html.matchAll(/data-ep-index="(\d+)"/g)){const el=new Element();el.dataset.epIndex=idx;this.children.push(el);}
  }
  set src(value){this._src=value;media.push(value);}get src(){return this._src;}
  append(...els){this.children.push(...els);}
  remove(){if(this.id)delete ids[this.id];}
  setAttribute(){}
  removeAttribute(k){if(k==='src')this._src='';}
  insertAdjacentElement(where,element){assert.equal(where,'afterend');ids[element.id]=element;}
  querySelectorAll(s){const k=s==='[data-lang]'?'lang':s==='[data-hd-index]'?'hdIndex':s==='.episode'?'epIndex':null;return k?this.children.filter(child=>child.dataset[k]!==undefined):[];}
  closest(){return new Element();}
  pause(){this.paused=true;}
  load(){}
  play(){this.paused=false;queueMicrotask(()=>this.dispatchEvent(new Event('playing')));return Promise.resolve();}
 }
 for(const id of ['playerStage','episodeList','watchTitle','currentEpisode'])ids[id]=new Element();
 class FakeHls{
  static Events={MANIFEST_PARSED:'manifestParsed',ERROR:'error'};
  static isSupported(){return true;}
  constructor(){this.callbacks={};this.levels=[{height:720,bitrate:1000000}];this.audioTracks=[];this.destroyed=false;}
  on(event,fn){this.callbacks[event]=fn;}
  loadSource(url){media.push(url);}
  attachMedia(){queueMicrotask(()=>{if(!this.destroyed)this.callbacks.manifestParsed?.();});}
  destroy(){this.destroyed=true;}
  fail(){this.callbacks.error?.('error',{fatal:true,details:'manifestLoadError'});}
 }
 const document=Object.assign(new Element(),{querySelector:s=>ids[s.slice(1)],querySelectorAll:()=>[],createElement:()=>new Element(),getElementById:id=>ids[id]});
 const sandbox={document,Hls:FakeHls,window:null,location:{pathname:'/watch.html',search:'?animeId=999&title=Original+Test'},URLSearchParams,URL,AbortController,setTimeout,clearTimeout,console,
  localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},fetch:async(url,opts)=>{
   requests.push({url,opts});const response=data=>({ok:true,json:async()=>data});
   if(url==='https://graphql.anilist.co')return response({data:{Media:{id:999,title:{english:'Original Test',romaji:'Original Test'},coverImage:{},seasonYear:2026,episodes:2}}});
   if(url.includes('/episodes/'))return response({providers:{anihq:{episodes:{sub:[{id:'1',number:1,audio:'sub'}]}},reanime:{episodes:{dub:[{id:'1',number:1,audio:'dub'}]}}}});
   if(url==='/api/dub/episodes')return response({catalogId:'catalog-test',episodes:[{id:'1',number:1,title:'Episode 1',provider:'anime-sdk',audio:'dub'}]});
   if(url==='/api/dub/watch'){assert.equal(JSON.parse(opts.body).catalogId,'catalog-test');return response({audio:'dub',streams:[{url:dubUrl(1),type:kind,label:'HD-1',resolution:720},{url:dubUrl(2),type:kind,label:'HD-2',resolution:480}]});}
   if(url.includes('/watch/anihq/'))return response({audio:'sub',streams:[{url:'https://media.example.invalid/sub.mp4',type:'mp4'}]});
   assert.fail('Unexpected route '+url);
  }};
 sandbox.window=sandbox;
 const code=fs.readFileSync(path.join(__dirname,'../assets/app.js'),'utf8').replace('document.addEventListener("DOMContentLoaded",init);','window.testLoadWatch=loadWatch;');
 vm.runInNewContext(code,sandbox);
 const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}assert.fail('Timed out waiting for routing');};
 try{
  await sandbox.testLoadWatch();
  assert(media.includes('https://media.example.invalid/sub.mp4'));
  assert(!requests.some(r=>r.url.startsWith('/api/dub/')));
  const tab=lang=>ids.episodeList.querySelectorAll('[data-lang]').find(b=>b.dataset.lang===lang);
  tab('dub').dispatchEvent(new Event('click'));
  await wait(()=>media.includes(dubUrl(1)));
  assert.equal(requests.filter(r=>r.url==='/api/dub/episodes').length,1);
  assert(!requests.some(r=>r.url.includes('/watch/reanime/')));
  assert(ids.yvPlaybackExtras);
  assert.equal(ids.yvPlaybackExtras.querySelectorAll('[data-hd-index]')[0].textContent,'HD-1 · 720p');
  const fail=()=>kind==='hls'?sandbox.__yvActiveHls.fail():ids.yvVideo.dispatchEvent(new Event('error'));
  fail();
  await wait(()=>media.at(-1)===dubUrl(2));
  fail();
  const failedCount=media.length;
  await new Promise(r=>setTimeout(r,60));
  assert.equal(media.length,failedCount);
  assert.equal(ids.yvHdStatus.textContent,'Playback unavailable');
  ids.yvPlaybackExtras.querySelectorAll('[data-hd-index]')[0].dispatchEvent(new Event('click'));
  await wait(()=>media.at(-1)===dubUrl(1));
  ids.yvPlaybackExtras.querySelectorAll('[data-hd-index]')[1].dispatchEvent(new Event('click'));
  await wait(()=>media.at(-1)===dubUrl(2));
  fail();
  await wait(()=>media.at(-1)===dubUrl(1));
  fail();
  assert.equal(ids.yvHdStatus.textContent,'Playback unavailable');
  assert.equal(requests.filter(r=>r.url==='/api/dub/watch').length,1);
  tab('sub').dispatchEvent(new Event('click'));
  await wait(()=>media.at(-1)==='https://media.example.invalid/sub.mp4');
  assert.equal(requests.filter(r=>r.url==='/api/dub/watch').length,1);
 }finally{sandbox.__yvPlaybackCleanup?.();}
});
