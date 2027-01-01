// YoruVerse single-window supervisor: website + the API's declared npm start script.
'use strict';
const express = require('express');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const http = require('http');
const {setting,trafficGuard,createPublicAssets}=require('./performance.cjs');
const {createCatalogue}=require('./catalogue-cache.cjs');

const ROOT = __dirname;
const HOSTED=process.env.VERCEL==='1'||process.env.YORUVERSE_HOSTED==='1';
const hostedMedia=HOSTED?require('./hosted-media.cjs').createHostedMedia():null;
const envFile = path.join(ROOT, '.env');
if (!HOSTED && fs.existsSync(envFile)) {
  if (typeof process.loadEnvFile === 'function') process.loadEnvFile(envFile);
  else console.warn('[YoruVerse] This Node version cannot read .env directly. Use Node.js 24 or set environment variables before launch.');
}
const PORT = Number(process.env.PORT || 8080);
const API_PORT = Number(process.env.ANIVEXA_PORT || 4000);
const API_DIR = path.resolve(process.env.YORUVERSE_API_DIR || path.join(ROOT, 'anivexa-api'));
const API_URL = `http://127.0.0.1:${API_PORT}`;
let apiProcess = null;
let apiInstallProcess = null;
let webServer = null;
let shuttingDown = false;

function log(message) { console.log(`[YoruVerse] ${message}`); }
function checkApi(timeoutMs = 1200) {
  if(HOSTED)return hostedMedia.check();
  return new Promise(resolve => {
    const req = http.get(`${API_URL}/`, res => {
      res.resume();
      resolve({ ok: res.statusCode >= 200 && res.statusCode < 500, status: res.statusCode });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', err => resolve({ ok: false, error: err.message }));
  });
}
async function waitForApi(maxMs = 30000) {
  const started = Date.now();
  while (!shuttingDown && Date.now() - started < maxMs) {
    const result = await checkApi();
    if (result.ok) return result;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  return { ok: false, error: `not ready after ${maxMs / 1000}s` };
}
function startApi() {
  if (process.env.YORUVERSE_START_API !== '1') {
    log(`API auto-start disabled; expecting an API at ${API_URL}`);
    return false;
  }
  const manifestPath = path.join(API_DIR, 'package.json');
  if (!fs.existsSync(manifestPath)) {
    log(`ERROR: API package.json not found: ${manifestPath}`);
    return false;
  }
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); }
  catch (err) { log(`ERROR: API package.json is invalid: ${err.message}`); return false; }
  if (!manifest.scripts || !manifest.scripts.start) {
    log('ERROR: API package.json does not define scripts.start; refusing to guess an entry point.');
    return false;
  }
  log(`Starting API in ${API_DIR}...`);
  const direct = manifest.scripts.start.trim() === 'node server.js';
  const command = direct ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const apiEnv = {...process.env, PORT:String(API_PORT), HOST:'127.0.0.1'};
  delete apiEnv.ANIMEDOC_API_KEY;
  delete apiEnv.DUB_PROVIDER_MODULE;
  delete apiEnv.DUB_CATALOG_FILE;
  apiProcess = spawn(command, direct ? ['server.js'] : ['start'], {
    cwd: API_DIR,
    env: apiEnv,
    stdio: 'inherit',
    windowsHide: true,
    shell: !direct && process.platform === 'win32'
  });
  apiProcess.on('error', err => log(`ERROR: API process could not start: ${err.message}`));
  apiProcess.on('exit', (code, signal) => {
    if (!shuttingDown) log(`API process exited (code=${code}, signal=${signal || 'none'}).`);
  });
  return true;
}
function openBrowser(url) {
  if (process.env.YORUVERSE_NO_BROWSER === '1') return;
  let child;
  if (process.platform === 'win32') child = spawn('cmd.exe', ['/d', '/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true });
  else if (process.platform === 'darwin') child = spawn('open', [url], { detached: true, stdio: 'ignore' });
  else child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
  child.on('error', err => log('Could not open the browser automatically: ' + err.message + '. Open ' + url + ' manually.'));
  child.unref();
}
const app = express();
app.disable('x-powered-by');
// Only set this to a known trusted reverse proxy (not arbitrary forwarded headers).
if(process.env.YORUVERSE_TRUST_PROXY==='loopback')app.set('trust proxy','loopback');
const guard=trafficGuard({
 rate:setting('YORUVERSE_API_RATE',180,10,20000),
 burst:setting('YORUVERSE_API_BURST',45,5,2000),
 maxActive:setting('YORUVERSE_API_ACTIVE',48,4,500)
});
const catalogue=createCatalogue({maxPending:setting('YORUVERSE_CATALOGUE_ACTIVE',6,1,24)});
const apiAgent=new http.Agent({keepAlive:true,maxSockets:32,maxFreeSockets:8,timeout:30000});
app.use('/api',guard.middleware);
app.use('/api/dub',express.json({limit:'32kb'}));
app.post('/api/catalogue',express.json({limit:'12kb'}),async(req,res)=>{
 const result=await catalogue.lookup(req.body);
 if(res.destroyed)return;
 res.set('Cache-Control',result.status===200&&result.maxAge>0?'private, max-age='+result.maxAge:'no-store');
 if(result.retry)res.set('Retry-After',String(result.retry));
 res.status(result.status).json(result.body);
});
let healthResult=null,healthTask=null;
function cachedHealth(){
 if(healthResult&&Date.now()-healthResult.time<2000)return Promise.resolve(healthResult.value);
 if(!healthTask)healthTask=checkApi(3000).then(value=>{healthResult={time:Date.now(),value};return value;}).finally(()=>{healthTask=null;});
 return healthTask;
}

app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/api/health', async (_req, res) => {
  const result = await cachedHealth();
  res.status(result.ok ? 200 : 503).json({ ok: result.ok });
});
if(HOSTED){
 app.use('/api/dub',hostedMedia.handle);
 app.use('/api/anivexa',hostedMedia.handle);
}else{
 require('./sdk-dub.cjs').registerSdkDub(app,{log});
 app.use('/api/anivexa', (req, res) => {
  const upstreamPath = req.originalUrl.replace(/^\/api\/anivexa/, '') || '/';
  const headers={...req.headers,host:`127.0.0.1:${API_PORT}`};
  // Do not forward hop-by-hop connection headers to the pooled local socket.
  const hops=['connection','keep-alive','proxy-authorization','proxy-authenticate','te','trailer','transfer-encoding','upgrade',...String(headers.connection||'').split(',').map(x=>x.trim().toLowerCase())];
  for(const name of hops)delete headers[name];
  let upstream=null;
  const proxyReq = http.request(`${API_URL}${upstreamPath}`, {
    method:req.method,headers,agent:apiAgent,timeout:30000
  }, proxyRes => {
    upstream=proxyRes;
    const out={...proxyRes.headers};
    for(const name of ['connection','keep-alive','transfer-encoding','upgrade',...String(out.connection||'').split(',').map(x=>x.trim().toLowerCase())])delete out[name];
    res.writeHead(proxyRes.statusCode||502,out);
    proxyRes.on('error',()=>{if(!res.destroyed)res.destroy();});
    proxyRes.pipe(res);
  });
  const deadline=setTimeout(()=>{proxyReq.destroy(new Error('Request timed out'));upstream?.destroy();},35000);
  const clear=()=>clearTimeout(deadline);
  proxyReq.on('timeout',()=>proxyReq.destroy(new Error('Request timed out')));
  proxyReq.on('error',err=>{
    if(res.destroyed)return;
    log(`API proxy error: ${err.code||err.message}`);
    if(!res.headersSent)res.status(503).json({error:'Episodes are temporarily unavailable. Please try again.'});
    else res.destroy();
  });
  res.once('finish',clear);
  res.once('close',()=>{clear();if(!res.writableFinished){proxyReq.destroy();upstream?.destroy();}});
  req.once('aborted',()=>proxyReq.destroy());
  req.pipe(proxyReq);
 });
}
// Public files only. Never expose server configuration, API source, or logs.
const staticOptions = {maxAge:process.env.NODE_ENV === 'production' ? '1h' : 0,dotfiles:'deny'};
const pages = new Set(['index','about','browse','community','detail','help','history','my-list','offline','privacy','profile','schedule','settings','terms','watch']);
if(HOSTED){
 // Vercel serves public/ through its CDN. The bundled templates also provide
 // clean-path HTML routes when a request reaches the Express function.
 const html=require('./vercel-pages.cjs');
app.use('/assets', express.static(path.join(ROOT, 'public', 'assets'), staticOptions));

app.get('/manifest.webmanifest', (_req, res) => {
  res.sendFile(path.join(ROOT, 'public', 'manifest.webmanifest'));
});

app.get('/sw.js', (_req, res) => {
  res.sendFile(path.join(ROOT, 'public', 'sw.js'));
});
 app.get('/',(_req,res)=>res.type('html').set('Cache-Control','no-cache').send(html.index));
 app.get('/:file',(req,res,next)=>{
  const name=req.params.file.replace(/\.html$/,'');
  if(pages.has(name))return res.type('html').set('Cache-Control','no-cache').send(html[name]);
  next();
 });
}else{
 app.use(createPublicAssets(ROOT,pages));
 app.use('/assets',express.static(path.join(ROOT,'assets'),{...staticOptions,maxAge:86400000}));
 app.get('/',(_req,res)=>res.sendFile(path.join(ROOT,'index.html')));
app.get('/:file',(req,res,next)=>{
  const file=req.params.file;
  if(file==='manifest.webmanifest'||file==='sw.js')return res.sendFile(path.join(ROOT,file));
  const name=file.replace(/\.html$/,'');
  if(pages.has(name))return res.sendFile(path.join(ROOT,name+'.html'));
  next();
 });
}
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.status(404).send('Not found');
});
app.use((err, _req, res, _next) => {
  log(`Web server error: ${err.message}`);
  if (!res.headersSent) res.status(err.status===413?413:err.status===400?400:500).json({ error: 'Could not complete this request. Please try again.' });
});
function stopChild(child) {
  if (!child || child.exitCode !== null || !child.pid) return;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    killer.on('error', () => child.kill());
  } else child.kill('SIGTERM');
}
function stopApi() {
  stopChild(apiInstallProcess);
  stopChild(apiProcess);
}
async function startApiInBackground() {
  if (process.env.YORUVERSE_START_API !== '1') {
    const result = await checkApi();
    if (!shuttingDown) log(result.ok ? 'API is responding.' : `WARNING: API is not responding at ${API_URL}.`);
    return;
  }
  try {
    if (process.env.YORUVERSE_INSTALL_API === '1') {
      log('Checking API dependencies in the background. You can already browse the website.');
      await require('./startup-deps.cjs').ensureDependencies(API_DIR, {
        log, onChild: child => { apiInstallProcess = child; }
      });
    }
    if (shuttingDown || !startApi()) return;
    log(`Waiting for API at ${API_URL} (website is already open)...`);
    const result = await waitForApi();
    if (shuttingDown) return;
    if (result.ok) log(`API is responding (HTTP ${result.status}).`);
    else log(`WARNING: API did not become ready: ${result.error}. Website remains available; episode playback may be unavailable.`);
  } catch (err) {
    if (!shuttingDown) log('WARNING: API startup failed: ' + err.message + '. Website remains available. Restart to retry.');
  }
}
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  log('Shutting down services...');
  stopApi();
  clearInterval(performanceLog);
  apiAgent.destroy();
  if (webServer) webServer.close();
}
let previousRequests=0;
const performanceLog=HOSTED?null:setInterval(()=>{
 const g=guard.stats(),c=catalogue.stats(),total=g.accepted+g.rejected+g.limited;
 if(total!==previousRequests){previousRequests=total;log(`Performance: requests=${total}, active=${g.active}, busy=${g.rejected}, limited=${g.limited}, catalogue-hits=${c.hits}, shared-requests=${c.joined}, cache=${Math.round(c.bytes/1024)}KiB, RSS=${Math.round(process.memoryUsage().rss/1024/1024)}MiB`);}
},60000);performanceLog?.unref();
async function main() {
  webServer = app.listen(PORT, '0.0.0.0', () => {
    log(`Website is running at http://localhost:${PORT}`);
    log(`Website health: http://localhost:${PORT}/health`);
    log(`API health: http://localhost:${PORT}/api/health`);
    // The homepage isn't dependent on API installation or readiness.
    openBrowser(`http://localhost:${PORT}`);
    void startApiInBackground();
  });
  webServer.on('error', err => {
    log(`ERROR: Website could not listen on port ${PORT}: ${err.message}`);
    process.exitCode = 1;
    shutdown();
  });
}
module.exports=app;
// Importing the HTTP handler in Vercel never launches a companion process,
// opens a browser, starts an interval, or binds a local listening port.
if(!HOSTED && require.main===module){
 process.on('SIGINT',()=>shutdown());
 process.on('SIGTERM',()=>shutdown());
 main().catch(err=>{log(`FATAL: ${err.stack||err}`);shutdown();process.exitCode=1;});
}
