'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
function harness(fetcher){
 const data=new Map();
 const context={window:{},document:{createElement:()=>({textContent:''})},location:{pathname:'/index.html',search:'',href:'http://localhost:8080/index.html'},URLSearchParams,URL,AbortController,setTimeout,clearTimeout,console,localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)},fetch:fetcher};
 vm.runInNewContext(read('assets/app.js').replace('document.addEventListener("DOMContentLoaded",init);','window.exports={normalize,fetchList,cachedList,LIST_QUERY,FEATURED_QUERY,featureWindow,recentFeatures,titleArtwork,artFit};'),context);
 return context.window.exports;
}
test('featured query uses bounded release dates and airing status; ordinary catalogues unchanged',async()=>{
 let requests=[];const h=harness(async(_u,opts)=>{requests.push(JSON.parse(opts.body));return {ok:true,json:async()=>({data:{Page:{media:[{id:1,title:{english:'Original test'},startDate:{year:2026,month:12,day:20},coverImage:{extraLarge:'https://example.test/cover.webp'}}]}}})}});
 const vars={perPage:24,status:'RELEASING',sort:['START_DATE_DESC','POPULARITY_DESC'],...h.featureWindow(new Date(2026,11,31))};
 await h.fetchList(vars);await h.fetchList(vars);await h.fetchList({perPage:24,sort:['TRENDING_DESC']});
 assert.equal(requests.length,2);assert.match(requests[0].query,/startDate_greater:\$startDate_greater/);assert.match(requests[0].query,/startDate_lesser:\$startDate_lesser/);
 assert.equal(requests[0].variables.status,'RELEASING');assert.equal(requests[0].variables.startDate_lesser,20270101);
 assert.equal(requests[1].query,h.LIST_QUERY);assert.equal(h.cachedList(vars).media[0].id,1);
});
test('hero rejects undated, old, invalid, future and finished records',()=>{
 const h=harness(()=>{throw Error('no network')});const range=h.featureWindow(new Date(2026,11,31));
 const make=(id,date,status='Airing')=>({id,startDate:date,status,poster:'cover.webp'});
 const items=[make(1,null),make(2,{year:1985,month:1,day:1}),make(3,{year:2026,month:12,day:32}),make(4,{year:2027,month:1,day:5}),make(5,{year:2026,month:12,day:5},'Finished'),make(6,{year:2026,month:12,day:5})];
 assert.deepEqual(Array.from(h.recentFeatures(items,range),m=>m.id),[6]);
});
test('banner and portrait artwork remain separate; clicked artwork has priority with title fallback',()=>{
 const h=harness(()=>{throw Error('no network')});
 const m=h.normalize({id:1,title:{english:'Original test'},coverImage:{extraLarge:'cover.webp'}});
 assert.equal(m.poster,'cover.webp');assert.equal(m.banner,'cover.webp');assert.equal(m.heroBanner,'');
 assert.equal(h.normalize({id:2,bannerImage:'wide.webp'}).heroBanner,'wide.webp');
 const art=h.titleArtwork({...m,heroBanner:'wide.webp'},{poster:'clicked.webp',backdrop:'clicked-banner.webp'});
 assert.deepEqual(Array.from(art.poster),['http://localhost:8080/clicked.webp','http://localhost:8080/cover.webp']);
 assert.equal(art.backdrop[0],'http://localhost:8080/clicked-banner.webp');
 assert.equal(h.titleArtwork({poster:'javascript:alert(1)'}).backdrop.length,0);
});
test('artwork resolution is classified without limiting its rendered size',()=>{
 const h=harness(()=>{throw Error('no network')});const host={getBoundingClientRect:()=>({width:1365,height:382})};
 assert.equal(h.artFit({naturalWidth:3840,naturalHeight:2160},host),'native');
 assert.equal(h.artFit({naturalWidth:320,naturalHeight:480},host),'upscaled');
 assert.equal(h.artFit({naturalWidth:640,naturalHeight:360},host),'upscaled');
 const css=read('assets/artwork.css');assert.match(css,/object-fit:cover/);assert.doesNotMatch(css,/scale-down|--art-fit-width|--art-fit-height|mask-image:linear-gradient/);
});
test('extra latest row removed, original homepage sections and artwork layering preserved',()=>{
 const html=read('index.html');assert.doesNotMatch(html,/homeLatest|Latest releases/);
 assert.ok(html.indexOf('class="discovery-strip"')>html.indexOf('id="heroDots"'));
 assert.match(html,/href="assets\/cinema\.css"/);assert.match(read('detail.html'),/class="bg-fixed detail-scene"/);
 assert.match(read('detail.html'),/href="assets\/artwork\.css"/);assert.doesNotMatch(read('watch.html'),/artwork\.css|cinema\.css/);assert.match(read('sw.js'),/assets\/artwork\.css/);
});
