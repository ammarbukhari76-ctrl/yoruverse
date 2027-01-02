'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process'),{once}=require('node:events');
const express=require('express'),{createHostedMedia}=require('../hosted-media.cjs');
const root=path.resolve(__dirname,'..');
async function withServer(t,app){
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections?.();return new Promise(r=>server.close(r));});
 return 'http://127.0.0.1:'+server.address().port;
}
test('deployment declares only app; public assets and HTML match source',()=>{
 const config=require('../vercel.json');assert.deepEqual(Object.keys(config.services),['app']);
 assert.equal(config.services.app.entrypoint,'server.js');
 const pages=require('../vercel-pages.cjs');
 assert.equal(Object.keys(pages).length,15);
 for(const [name,html] of Object.entries(pages)){
  assert.equal(fs.readFileSync(path.join(root,name+'.html'),'utf8'),html);
  assert.equal(fs.readFileSync(path.join(root,'public',name+'.html'),'utf8'),html);
 }
 for(const file of ['manifest.webmanifest','sw.js','assets/app.js','assets/styles.css','assets/hero-night.webp','assets/fonts/manrope.woff2']){
  assert.deepEqual(fs.readFileSync(path.join(root,'public',file)),fs.readFileSync(path.join(root,file)));
 }
 for(const file of ['.env','.env.example','server.js','anivexa-api','hosted-media.cjs','package.json','dub-catalog.json'])
  assert.equal(fs.existsSync(path.join(root,'public',file)),false);
});
test('importing hosted handler exits without starting background processes',()=>{
 const result=spawnSync(process.execPath,['-e','require("./server.js"); console.log("imported")'],{cwd:root,env:{...process.env,VERCEL:'1',YORUVERSE_START_API:'1',YORUVERSE_AUTHORIZED_API_URL:''},timeout:5000,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);assert.equal(result.stdout.trim(),'imported');
});
test('hosted pages and health work without exposing configuration; playback fails clearly',async t=>{
 process.env.VERCEL='1';process.env.YORUVERSE_AUTHORIZED_API_URL='';
 const app=require('../server.js'),base=await withServer(t,app);
 for(const route of ['/','/detail.html','/watch','/health'])assert.equal((await fetch(base+route)).status,200);
 for(const route of ['/server.js','/.env.example','/vercel-pages.cjs','/anivexa-api/server.js'])assert.equal((await fetch(base+route)).status,404);
 assert.equal((await fetch(base+'/api/health')).status,503);
 assert.equal((await fetch(base+'/api/dub/episodes',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,503);
 const r=await fetch(base+'/api/anivexa/episodes/example');assert.equal(r.status,503);assert.match((await r.json()).error,/temporarily unavailable/);
});
test('authorized media adapter only forwards bounded JSON to configured origin with no visitor secrets',async t=>{
 const calls=[];const hosted=createHostedMedia({base:'https://authorized.example',fetcher:async(url,init)=>{
  calls.push({url,init});
  return url.endsWith('/api/health')?Response.json({ok:true}):url.includes('expired')?new Response(null,{status:410}):url.includes('oversize')?Response.json({text:'x'.repeat(2*1024*1024)}):url.includes('nonjson')?new Response('not json'):Response.json({episodes:[{number:1,language:'dub'}]});
 }});
 assert.deepEqual(await hosted.check(),{ok:true});
 const app=express();app.use(express.json());app.use(hosted.handle);const base=await withServer(t,app);
 const r=await fetch(base+'/api/dub/episodes',{method:'POST',headers:{'Content-Type':'application/json',Cookie:'private',Authorization:'Bearer private'},body:'{"example":1}'});
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal((await r.json()).episodes[0].number,1);
 assert.equal(calls.at(-1).url,'https://authorized.example/api/dub/episodes');assert.equal(calls.at(-1).init.redirect,'error');assert.equal(calls.at(-1).init.headers.Cookie,undefined);assert.equal(calls.at(-1).init.headers.Authorization,undefined);
 const count=calls.length;assert.equal((await fetch(base+'/private')).status,404);assert.equal(calls.length,count);
 assert.equal((await fetch(base+'/api/anivexa/watch/expired')).status,410);
 assert.equal((await fetch(base+'/api/anivexa/episodes/oversize')).status,503);
 assert.equal((await fetch(base+'/api/anivexa/episodes/nonjson')).status,503);
 assert.equal(createHostedMedia({base:'http://authorized.example'}).configured,false);
});
