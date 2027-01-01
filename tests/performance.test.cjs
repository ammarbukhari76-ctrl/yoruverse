'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),express=require('express'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),zlib=require('node:zlib');
const {once}=require('node:events');
const {createCatalogue,validate}=require('../catalogue-cache.cjs');
const {LIST_QUERY,DETAIL_QUERY,RECS_QUERY,FEATURED_QUERY}=require('../catalogue-query.cjs');
const {trafficGuard,createPublicAssets}=require('../performance.cjs');
const root=path.resolve(__dirname,'..');
const data={data:{Page:{media:[{id:1,type:'ANIME',isAdult:false,title:{english:'Original test'}},{id:2,isAdult:true}],pageInfo:{total:2}}}};
const request=(variables={page:1,perPage:24,sort:['TRENDING_DESC']})=>({query:LIST_QUERY,variables});
const reply=(headers={})=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json',...headers}});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function serve(app,fn){
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 try{return await fn(server.address().port);}finally{server.closeAllConnections?.();await new Promise(r=>server.close(r));}
}
function get(port,url,headers={},method='GET'){
 return new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port,path:url,headers,method},res=>{const parts=[];res.on('data',x=>parts.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(parts)}));res.on('error',reject)});req.on('error',reject);req.end();});
}
test('compression / ETag / HEAD preserve the exact public files; private files unavailable',async()=>{
 const app=express();app.use(createPublicAssets(root,new Set(['index','watch','detail'])));
 await serve(app,async port=>{
  const original=fs.readFileSync(path.join(root,'assets/app.js'));
  const plain=await get(port,'/assets/app.js',{'Accept-Encoding':'identity'});
  const brotli=await get(port,'/assets/app.js',{'Accept-Encoding':'br, gzip'});
  const gzip=await get(port,'/assets/app.js',{'Accept-Encoding':'gzip'});
  assert.equal(plain.status,200);assert.deepEqual(plain.body,original);
  assert.equal(brotli.headers['content-encoding'],'br');assert.deepEqual(zlib.brotliDecompressSync(brotli.body),original);
  assert.equal(gzip.headers['content-encoding'],'gzip');assert.deepEqual(zlib.gunzipSync(gzip.body),original);
  assert.ok(brotli.body.length<original.length*.5);
  assert.match(brotli.headers.vary,/Accept-Encoding/);
  assert.equal((await get(port,'/assets/app.js',{'Accept-Encoding':'br','If-None-Match':brotli.headers.etag})).status,304);
  const head=await get(port,'/assets/app.js',{'Accept-Encoding':'br'},'HEAD');assert.equal(head.body.length,0);assert.equal(+head.headers['content-length'],brotli.body.length);
  assert.equal((await get(port,'/server.js')).status,404);
  assert.equal((await get(port,'/assets/config.js')).headers['cache-control'],'no-cache');
  assert.equal((await get(port,'/watch.html')).status,200);
 });
});
test('100 concurrent identical metadata lookups share one upstream call; cache remains bounded and filters adult content',async()=>{
 let calls=0,time=0;
 const c=createCatalogue({fetcher:async(url,opts)=>{calls++;assert.equal(url,'https://graphql.anilist.co');assert.equal(opts.redirect,'error');await delay(15);return reply()},now:()=>time,ttlMs:120000,maxEntries:2});
 const replies=await Promise.all(Array.from({length:100},()=>c.lookup(request())));
 assert.equal(calls,1);assert.equal(c.stats().joined,99);assert.ok(replies.every(r=>r.status===200&&r.body.data.Page.media.length===1));
 await c.lookup(request({sort:['TRENDING_DESC'],perPage:24,page:1}));assert.equal(calls,1);
 time=120001;await c.lookup(request());assert.equal(calls,2);
 await c.lookup(request({page:2,perPage:24}));await c.lookup(request({page:3,perPage:24}));assert.equal(c.stats().entries,2);assert.ok(c.stats().bytes<8*1024*1024);
});
test('searches and upstream private/no-store responses are not retained; invalid graph requests never run',async()=>{
 let calls=0;const c=createCatalogue({fetcher:async()=>{calls++;return reply({'Cache-Control':'private, no-store'})}});
 await c.lookup(request());await c.lookup(request());assert.equal(calls,2);assert.equal(c.stats().entries,0);
 const searches=createCatalogue({fetcher:async()=>{calls++;return reply()}});
 const query=request({page:1,perPage:5,search:'Test anime',sort:['SEARCH_MATCH']});
 await searches.lookup(query);await searches.lookup(query);assert.equal(calls,4);assert.equal(searches.stats().entries,0);
 assert.equal((await searches.lookup({query:'mutation{foo}',variables:{}})).status,400);
 assert.equal((await searches.lookup(request({perPage:500}))).status,400);
 assert.equal(calls,4);
});
test('429 pauses outbound metadata requests for Retry-After; cache hits remain available',async()=>{
 let time=0,calls=0;
 const c=createCatalogue({now:()=>time,fetcher:async()=>{calls++;return calls===2?new Response('busy',{status:429,headers:{'Retry-After':'30'}}):reply()}});
 await c.lookup(request());const other=request({page:2,perPage:24});
 assert.equal((await c.lookup(other)).retry,30);
 assert.equal((await c.lookup(request({page:3,perPage:24}))).status,429);
 assert.equal((await c.lookup(request())).status,200);assert.equal(calls,2);
 time=30001;assert.equal((await c.lookup(other)).status,200);assert.equal(calls,3);
});
test('unique outbound metadata requests have a hard concurrency cap',async()=>{
 let release;const wait=new Promise(r=>{release=r});
 const c=createCatalogue({maxPending:2,fetcher:async()=>{await wait;return reply()}});
 const a=c.lookup(request({perPage:10,page:1})),b=c.lookup(request({perPage:10,page:2}));
 assert.equal((await c.lookup(request({perPage:10,page:3}))).status,503);
 assert.equal(c.stats().pending,2);release();await Promise.all([a,b]);assert.equal(c.stats().pending,0);
});
test('traffic guard caps per-client bursts and simultaneous requests, releases on completion',async()=>{
 let time=0,release;const wait=new Promise(r=>{release=r});
 const g=trafficGuard({rate:60,burst:5,maxActive:2,now:()=>time});const app=express();
 app.use(g.middleware);app.get('/work',async(_req,res)=>{await wait;res.json({ok:true})});
 await serve(app,async port=>{
  const a=get(port,'/work'),b=get(port,'/work');
  for(let i=0;i<100&&g.stats().active<2;i++)await delay(2);
  assert.equal(g.stats().active,2);
  const busy=await get(port,'/work');assert.equal(busy.status,503);assert.equal(busy.headers['retry-after'],'2');
  release();assert.equal((await a).status,200);assert.equal((await b).status,200);
  assert.equal((await get(port,'/work')).status,200);assert.equal((await get(port,'/work')).status,200);
  const limited=await get(port,'/work',{'X-Forwarded-For':'203.0.113.2'});assert.equal(limited.status,429);
  time=1000;assert.equal((await get(port,'/work')).status,200);assert.equal(g.stats().active,0);
 });
});
test('browser query shapes match the server allow-list',()=>{
 const vm=require('node:vm'),context={window:{},document:{createElement:()=>({})},location:{pathname:'/index.html',search:''},URL,URLSearchParams,localStorage:{getItem:()=>null},AbortController};
 vm.runInNewContext(fs.readFileSync(path.join(root,'assets/app.js'),'utf8').replace('document.addEventListener("DOMContentLoaded",init);','window.queries={LIST_QUERY,FEATURED_QUERY,DETAIL_QUERY,RECS_QUERY};'),context);
 for(const [name,query] of Object.entries({LIST_QUERY,DETAIL_QUERY,RECS_QUERY,FEATURED_QUERY}))assert.equal(context.window.queries[name],query);
 assert.ok(validate({query:FEATURED_QUERY,variables:{perPage:24,page:1,startDate_greater:20260101,startDate_lesser:20270101,status:'RELEASING',sort:['START_DATE_DESC','POPULARITY_DESC']}}));
});
