'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const internal=/\b(?:API|AniList|Anivexa|anime-sdk|AnimeDoc|Consumet|backend|prototype|provider|localStorage|cache|database|configuration)\b/i;
test('viewer page text avoids internal implementation terminology',()=>{
 for(const name of fs.readdirSync(root).filter(n=>n.endsWith('.html'))){
  const markup=fs.readFileSync(path.join(root,name),'utf8');
  const visible=markup.replace(/<!--[\s\S]*?-->/g,'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<[^>]+>/g,' ');
  assert.doesNotMatch(visible,internal,name);
 }
});
test('dynamic visitor copy does not include raw operational error data',()=>{
 const js=fs.readFileSync(path.join(root,'assets/app.js'),'utf8');
 for(const line of js.split('\n').filter(l=>!l.trimStart().startsWith('//'))){
  assert.doesNotMatch(line,/DUB · anime-sdk|Catalogue data is supplied by|Anime metadata via|Checking anime-sdk|Trying the next provider|escapeHTML\(lastError|showStatus\([^;\n]*,e\.message/);
 }
 assert.match(js,/No related seasons have been listed yet/);
 assert.match(js,/Playing · \$\{label\}/);
 assert.match(js,/English DUB episodes are unavailable right now/);
});
test('DUB failure responses are friendly and keep the original status',async()=>{
 const express=require('express'),{registerSdkDub}=require('../sdk-dub.cjs');
 const app=express();app.use(express.json());registerSdkDub(app,{provider:null,log:()=>{}});
 const server=app.listen(0,'127.0.0.1');
 try{
  await new Promise(r=>server.once('listening',r));
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/dub/episodes',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.equal(res.status,503);
  const body=await res.json();assert.equal(body.error,'English DUB is temporarily unavailable. Please try again.');assert.doesNotMatch(body.error,internal);
 }finally{await new Promise(r=>server.close(r));}
});
