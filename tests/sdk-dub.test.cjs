'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createDubAdapter,createCatalogProvider,streamsFrom}=require('../sdk-dub.cjs');
const dub=(url,quality='720p',extra={})=>({sourceUrl:'https://media.example.invalid/'+url,isHLS:true,quality,language:'dub',...extra});
const body={animeId:123,title:'Original Test',aliases:['Original Test'],year:2026};
const unit=(number,extra={})=>({id:'mock:episode-'+number,number,title:'Episode '+number,availableLanguages:['dub'],...extra});
function fake(overrides={}){
 const requests=[];
 const provider={
  async search(query,options){requests.push(['search',query,options]);return [{id:'mock:title',title:'Original Test',catalogType:'ANIME',availableLanguages:['dub'],year:2026}];},
  async fetchContentUnits(id,options){requests.push(['units',id,options]);return [unit(2),unit(1),unit(3,{availableLanguages:['sub']})];},
  async resolveStream(id,lang,options){requests.push(['watch',id,lang,options]);return {type:'video',streams:[dub('small.m3u8','480p'),dub('big.m3u8','720p')]};},
  ...overrides
 };
 return {provider,requests};
}
test('only explicit DUB episodes and exact episode number; two quality sources are retained',async()=>{
 const {provider,requests}=fake();
 const a=createDubAdapter({provider});
 const data=await a.episodes(body);
 assert.deepEqual(data.episodes.map(e=>e.number),[1,2]);
 const result=await a.watch({catalogId:data.catalogId,episode:2});
 assert.equal(result.audio,'dub');
 assert.equal(result.streams[0].label,'HD-1');
 assert.equal(result.streams[0].resolution,720);
 assert.equal(result.streams[1].label,'HD-2');
 assert.equal(result.streams[1].resolution,480);
 assert.equal(requests.at(-1)[1],'mock:episode-2');
 assert.equal(requests.at(-1)[2],'dub');
 await assert.rejects(a.watch({catalogId:data.catalogId,episode:3}),/exact/);
});
test('rejects SUB fallback, unlabeled language, custom headers, invalid URLs, duplicates',()=>{
 const result=streamsFrom({type:'video',streams:[dub('sub.m3u8','720p',{language:'sub'}),dub('unknown.m3u8','720p',{language:undefined}),dub('requires.m3u8','1080p',{headers:{Referer:'https://example.invalid'}}),dub('bad',{},{sourceUrl:'javascript:alert(1)'}),dub('valid.m3u8'),dub('valid.m3u8')]});
 assert.equal(result.length,1);
 assert.match(result[0].url,/valid\.m3u8$/);
});
test('no English DUB result errors, does not invent sources',async()=>{
 const {provider}=fake({resolveStream:async()=>({type:'video',streams:[dub('sub.m3u8','720p',{language:'sub'})]})});
 const a=createDubAdapter({provider});const result=await a.episodes(body);
 await assert.rejects(a.watch({catalogId:result.catalogId,episode:1}),/No verified/);
});
test('ambiguous titles and mismatched release year are rejected',async()=>{
 const row={title:'Original Test',catalogType:'ANIME',availableLanguages:['dub'],year:2026};
 const a=createDubAdapter({provider:fake({search:async()=>[{...row,id:'mock:one'},{...row,id:'mock:two'}]}).provider});
 await assert.rejects(a.episodes(body),/Multiple/);
 const b=createDubAdapter({provider:fake({search:async()=>[{...row,id:'mock:one',year:2025}]}).provider});
 await assert.rejects(b.episodes(body),/No verified/);
});
test('metadata cache and concurrent requests deduplicate; watch URLs are not cached',async()=>{
 const {provider,requests}=fake();
 let t=0;
 const a=createDubAdapter({provider,now:()=>t});
 const [one,two]=await Promise.all([a.episodes(body),a.episodes(body)]);
 assert.equal(one.catalogId,two.catalogId);
 assert.equal(requests.filter(r=>r[0]==='units').length,1);
 await a.episodes(body);
 assert.equal(requests.filter(r=>r[0]==='units').length,1);
 const watch={catalogId:one.catalogId,episode:1};
 await Promise.all([a.watch(watch),a.watch(watch)]);
 assert.equal(requests.filter(r=>r[0]==='watch').length,1);
 await a.watch(watch);
 assert.equal(requests.filter(r=>r[0]==='watch').length,2);
 t=601000;
 await assert.rejects(a.watch(watch),/expired/);
});
test('timeout and unconfigured provider report explicit errors',async()=>{
 const {provider}=fake({search:()=>new Promise(()=>{})});
 await assert.rejects(createDubAdapter({provider,timeoutMs:20}).episodes(body),/timed out/);
 await assert.rejects(createDubAdapter().episodes(body),/No authorized/);
});
test('actual anime-sdk 1.1.0 BaseProvider with local authorized test catalogue',async()=>{
 const sdk=require('anime-sdk');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yv-sdk-'));
 try{
  const file=path.join(dir,'catalog.json');
  fs.writeFileSync(file,JSON.stringify({titles:[{animeId:123,title:'Original Test',year:2026,authorized:true,episodes:[{number:1,audio:'dub',streams:[dub('first.m3u8'),dub('second.m3u8','480p')]},{number:2,audio:'sub',streams:[]}]}]}));
  const provider=createCatalogProvider(sdk,file);
  const a=createDubAdapter({provider});
  const data=await a.episodes(body);
  assert.deepEqual(data.episodes.map(e=>e.number),[1]);
  const result=await a.watch({catalogId:data.catalogId,episode:1});
  assert.equal(result.streams.length,2);
  assert.equal(result.streams[0].type,'hls');
  await assert.rejects(a.episodes({...body,animeId:321}),/No authorized/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
