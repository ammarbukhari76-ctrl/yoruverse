'use strict';
const fs=require('node:fs'), path=require('node:path'), {spawn}=require('node:child_process');
process.chdir(__dirname);
const log=fs.createWriteStream('.startup.log',{flags:'w'});
log.on('error',e=>console.error('Could not write .startup.log:',e.message));
function say(s){ console.log(s); log.write(s+'\n'); }
function run(command,args,cwd){
 return new Promise((resolve,reject)=>{
  const child=spawn(command,args,{cwd,stdio:['inherit','pipe','pipe']});
  for(const stream of [child.stdout,child.stderr]){
   stream.pipe(process.stdout,{end:false});
   stream.pipe(log,{end:false});
  }
  child.once('error',reject);
  child.once('close',code=>code===0?resolve():reject(Error(command+' stopped with code '+code)));
 });
}
async function start(){
 say('YoruVerse | Node '+process.version);
 if(Number(process.versions.node.split('.')[0])<18)throw Error('Install Node.js 24 with npm.');
 for(const f of ['server.js','package.json'])if(!fs.existsSync(path.join(__dirname,f)))throw Error('Missing '+f+'. Extract the full archive.');
 // Only the website dependencies are required before the homepage can open.
 // The website supervisor prepares the API in the background.
 await require('./startup-deps.cjs').ensureDependencies(__dirname,{log:say,logStream:log});
 Object.assign(process.env,{YORUVERSE_START_API:'1',YORUVERSE_INSTALL_API:'1',YORUVERSE_API_DIR:path.resolve('anivexa-api'),PORT:process.env.PORT||'8080',ANIVEXA_PORT:process.env.ANIVEXA_PORT||'4000',CACHE_ENABLED:'true'});
 say('Starting website. The API will initialize in the background.');
 await run(process.execPath,['server.js'],__dirname);
}
start().catch(e=>{say('Startup failed: '+e.message);process.exitCode=1});
