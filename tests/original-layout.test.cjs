'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
test('original homepage keeps full-width hero, genres, trailer gallery and channel order',()=>{
 const html=read('index.html');
 const ids=['hero','heroTrack','heroPrev','heroNext','heroDots','homeTrailers','homeAiring','homeTrending','homeTop','homeMovies'];
 const order=ids.map(id=>html.indexOf('id="'+id+'"'));
 assert.ok(order.every(x=>x>=0));
 assert.deepEqual(order,[...order].sort((a,b)=>a-b));
 assert.match(html,/<header class="hero" id="hero">/);
 assert.match(html,/<div class="mood-strip">/);
 assert.doesNotMatch(html,/nova\.css|eclipse\.css|afterglow\.css|eclipse-home|feature-deck/);
 const app=read('assets/app.js');assert.match(app,/<div class="primary-nav">/);assert.doesNotMatch(app,/<aside class="eclipse-rail"|class="nova-coverflow"/);
});
test('original watch page player and episode guide remain siblings in the watch layout',()=>{
 const html=read('watch.html');assert.match(html,/<div class="watch-layout"><div><div class="player-stage" id="playerStage">/);
 assert.match(html,/<aside class="episode-rail">/);assert.match(html,/id="episodeList"/);
});
