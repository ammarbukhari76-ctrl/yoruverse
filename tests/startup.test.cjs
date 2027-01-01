'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {ensureDependencies, npmInstallCommand, missingDependencies} = require('../startup-deps.cjs');

function makeFixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yoru-startup-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({dependencies:{'test-dependency':'1.0.0'},scripts:{start:'node server.js'}}));
  return dir;
}
test('dependency checks skip npm when already installed', async t => {
  const dir=makeFixture(t);
  assert.deepEqual(missingDependencies(dir),['test-dependency']);
  fs.mkdirSync(path.join(dir,'node_modules/test-dependency'),{recursive:true});
  fs.writeFileSync(path.join(dir,'node_modules/test-dependency/package.json'),'{}');
  const ran=await ensureDependencies(dir,{log:()=>{},spawnChild:()=>assert.fail('npm should not run')});
  assert.equal(ran,false);
});
test('fresh installs use the lockfile; Windows npm.exe wrapper uses cache-friendly flags',t=>{
  const dir=makeFixture(t);
  fs.writeFileSync(path.join(dir,'package-lock.json'),'{}');
  const fresh=npmInstallCommand(dir,'win32',{ComSpec:'cmd.exe'});
  assert.equal(fresh.command,'cmd.exe');
  assert.deepEqual(fresh.args.slice(0,4),['/d','/c','npm.cmd','ci']);
  assert.ok(fresh.args.includes('--prefer-offline'));
  fs.mkdirSync(path.join(dir,'node_modules'));
  assert.equal(npmInstallCommand(dir,'linux').args[0],'install');
});
async function freePort(){
  const s=http.createServer();s.listen(0,'127.0.0.1');await once(s,'listening');
  const port=s.address().port;await new Promise(resolve=>s.close(resolve));return port;
}
async function poll(fn,ms=8000){
  const end=Date.now()+ms;
  while(Date.now()<end){try{const result=await fn();if(result)return result;}catch{}await new Promise(r=>setTimeout(r,40));}
  throw Error('Timed out waiting for test service');
}
test('homepage is available before background dependency installation finishes', {skip:process.platform==='win32',timeout:15000},async t=>{
  const dir=makeFixture(t),bin=path.join(dir,'bin');fs.mkdirSync(bin);
  fs.writeFileSync(path.join(dir,'server.js'),"require('node:http').createServer((q,s)=>s.end('test API')).listen(Number(process.env.PORT),'127.0.0.1');");
  // Simulate npm without installing any real packages. It waits until the
  // test has verified that the homepage is reachable.
  fs.writeFileSync(path.join(bin,'npm'),`#!/usr/bin/env node
const fs=require('node:fs');
fs.writeFileSync('install-started','');
const timer=setInterval(()=>{
 if(!fs.existsSync('release-install'))return;
 clearInterval(timer);fs.mkdirSync('node_modules/test-dependency',{recursive:true});
 fs.writeFileSync('node_modules/test-dependency/package.json','{}');
},50);
`,{mode:0o755});
  const port=await freePort(),apiPort=await freePort();
  const child=spawn(process.execPath,['server.js'],{
    cwd:path.resolve(__dirname,'..'),
    env:{...process.env,PORT:String(port),ANIVEXA_PORT:String(apiPort),YORUVERSE_API_DIR:dir,YORUVERSE_START_API:'1',YORUVERSE_INSTALL_API:'1',YORUVERSE_NO_BROWSER:'1',PATH:bin+path.delimiter+process.env.PATH},
    stdio:['ignore','pipe','pipe']
  });
  let output='';child.stdout.on('data',v=>output+=v);child.stderr.on('data',v=>output+=v);
  t.after(async()=>{if(child.exitCode===null){child.kill();await Promise.race([once(child,'exit'),new Promise(r=>setTimeout(r,2000))]);}});
  const base='http://127.0.0.1:'+port;
  await poll(()=>fs.existsSync(path.join(dir,'install-started')));
  const homepage=await fetch(base+'/');
  assert.equal(homepage.status,200);assert.match(await homepage.text(),/YoruVerse/);
  const health=await fetch(base+'/health');assert.deepEqual(await health.json(),{ok:true});
  const apiHealth=await fetch(base+'/api/health');assert.equal(apiHealth.status,503);assert.deepEqual(await apiHealth.json(),{ok:false});
  for(const name of ['server.js','sdk-dub.cjs','.env.example','README.md','dub-catalog.example.json','anivexa-api/server.js'])assert.equal((await fetch(base+'/'+name)).status,404,name);
  const unavailable=await fetch(base+'/api/anivexa/episodes/test');assert.equal(unavailable.status,503);assert.deepEqual(await unavailable.json(),{error:'Episodes are temporarily unavailable. Please try again.'});
  fs.writeFileSync(path.join(dir,'release-install'),'');
  await poll(async()=> (await fetch(base+'/api/health')).ok);
  assert.ok(output.includes('Website is running'),output);
  assert.ok(output.includes('Still installing')||output.includes('Installing dependencies'),output);
});
