'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),{spawn}=require('node:child_process'),{once}=require('node:events'),{performance}=require('node:perf_hooks');
const {LIST_QUERY}=require('../catalogue-query.cjs');
const root=path.resolve(__dirname,'..');
async function port(){const s=http.createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function poll(fn){for(let i=0;i<120;i++){try{if(await fn())return}catch{}await new Promise(r=>setTimeout(r,50));}throw Error('Server startup timed out');}
test('actual server handles 100 concurrent local page requests and shares 25 metadata lookups', {timeout:15000}, async t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'yoru-load-'));
 const counter=path.join(tmp,'calls.txt'),hook=path.join(tmp,'mock.cjs');
 fs.writeFileSync(hook,`const fs=require('node:fs');global.fetch=async(url,opts)=>{if(url!=='https://graphql.anilist.co')throw Error('Unexpected external request');fs.appendFileSync(${JSON.stringify(counter)},'1\\n');await new Promise(r=>setTimeout(r,100));return new Response(JSON.stringify({data:{Page:{media:[{id:1,type:'ANIME',isAdult:false,title:{english:'Original test'}}],pageInfo:{total:1}}}}),{headers:{'Cache-Control':'public, max-age=120','Content-Type':'application/json'}});};`);
 let upstreamCalls=0;const upstream=http.createServer((req,res)=>{upstreamCalls++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,call:upstreamCalls}));});
 upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
 const p=await port(),base='http://127.0.0.1:'+p;
 const child=spawn(process.execPath,['-r',hook,'server.js'],{cwd:root,env:{...process.env,PORT:String(p),ANIVEXA_PORT:String(upstream.address().port),YORUVERSE_START_API:'0',YORUVERSE_NO_BROWSER:'1'},stdio:'ignore'});
 t.after(async()=>{if(child.exitCode===null){child.kill();await Promise.race([once(child,'exit'),new Promise(r=>setTimeout(r,1000))]);}upstream.closeAllConnections?.();await new Promise(r=>upstream.close(r));fs.rmSync(tmp,{recursive:true,force:true});});
 await poll(async()=> (await fetch(base+'/health')).ok);
 const start=performance.now();
 const pages=await Promise.all(Array.from({length:100},async()=>{const response=await fetch(base+'/');return {status:response.status,text:await response.text()};}));
 const elapsed=performance.now()-start;
 assert.ok(pages.every(r=>r.status===200&&r.text.includes('YoruVerse')));
 const body=JSON.stringify({query:LIST_QUERY,variables:{page:1,perPage:24,sort:['TRENDING_DESC']}});
 const results=await Promise.all(Array.from({length:25},async()=>{const r=await fetch(base+'/api/catalogue',{method:'POST',headers:{'Content-Type':'application/json'},body});return {status:r.status,data:await r.json()};}));
 assert.ok(results.every(r=>r.status===200&&r.data.data.Page.media[0].id===1));
 assert.equal(fs.readFileSync(counter,'utf8').trim().split('\n').length,1);
 const repeated=await fetch(base+'/api/catalogue',{method:'POST',headers:{'Content-Type':'application/json'},body});assert.equal(repeated.status,200);await repeated.json();
 assert.equal(fs.readFileSync(counter,'utf8').trim().split('\n').length,1);
 const api1=await(await fetch(base+'/api/anivexa/test')).json(),api2=await(await fetch(base+'/api/anivexa/test')).json();
 assert.notEqual(api1.call,api2.call);
 for(const privatePath of ['/performance.cjs','/catalogue-query.cjs','/catalogue-cache.cjs','.env.example','/README.md'])assert.equal((await fetch(base+'/'+privatePath.replace(/^\//,''))).status,404);
 t.diagnostic('100 local homepage HTTP requests in '+Math.round(elapsed)+'ms; 25 mock catalogue requests -> 1 upstream; no live provider contacted.');
});
