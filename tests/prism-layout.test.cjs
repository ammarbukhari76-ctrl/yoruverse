'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('shared Prism layer is loaded locally exactly once on every original page, and cached offline',()=>{
 const pages=fs.readdirSync(root).filter(p=>p.endsWith('.html'));
 assert.equal(pages.length,15);
 for(const page of pages)assert.equal((read(page).match(/href="assets\/prism\.css"/g)||[]).length,1,page);
 assert.match(read('sw.js'),/yoruverse-prism-final-v8/);assert.match(read('sw.js'),/assets\/prism\.css/);
});
test('Prism controls enhance the existing homepage, catalogue, collection and watch page',()=>{
 assert.match(read('index.html'),/id="prismReel"/);assert.match(read('index.html'),/id="orbitOpen"/);
 assert.match(read('browse.html'),/id="browseGenre"/);assert.match(read('browse.html'),/id="browseStatus"/);assert.match(read('browse.html'),/id="browseMore"/);
 assert.match(read('my-list.html'),/id="collectionSearch"/);
 assert.match(read('watch.html'),/id="cinemaLighting".*aria-pressed="false"/);
 assert.match(read('watch.html'),/id="playerStage"/);
});
