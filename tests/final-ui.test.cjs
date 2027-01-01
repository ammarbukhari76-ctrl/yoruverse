'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
function harness(fetcher,values=new Map()){
 const context={window:{},document:{createElement:()=>({textContent:''})},location:{pathname:'/index.html',search:'',href:'http://localhost:8080/index.html'},URLSearchParams,URL,AbortController,setTimeout,clearTimeout,console,localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},fetch:fetcher};
 vm.runInNewContext(read('assets/app.js').replace('document.addEventListener("DOMContentLoaded",init);','window.exports={normalize,fetchList,fetchDetail,fetchRecs,cachedList,LIST_QUERY,DETAIL_QUERY,RECS_QUERY,seasonNow};'),context);
 return context.window.exports;
}
const make=(id,type='ANIME',isAdult=false)=>({id,type,isAdult,title:{english:'Sample '+id},coverImage:{},trailer:{site:'youtube',id:'test0000001'}});
test('related seasons are requested and filtered by type; non-adult anime only',()=>{
 const h=harness(()=>{throw Error('not needed')});
 assert.match(h.DETAIL_QUERY,/node\{id type isAdult/);
 const m=h.normalize({...make(1),relations:{edges:[{relationType:'SEQUEL',node:make(2)},{relationType:'PREQUEL',node:make(3)},{relationType:'SOURCE',node:make(4,'MANGA')},{relationType:'SIDE_STORY',node:make(5,'ANIME',true)}]}});
 assert.deepEqual(Array.from(m.relations,r=>r.node.id),[2,3]);assert.equal(m.trailer,'test0000001');assert.equal(h.normalize(make(5,'ANIME',true)),null);assert.equal(h.normalize({...make(1),trailer:{site:'youtube',id:'invalid id'}}).trailer,null);
});
test('catalogue requests deduplicate in-flight and reuse a fresh cache across pages',async()=>{
 let calls=0;const values=new Map(),fetcher=async()=>{calls++;await new Promise(r=>setTimeout(r,10));return {ok:true,json:async()=>({data:{Page:{pageInfo:{total:2},media:[make(1),make(2,'ANIME',true)]}}})}};
 const h=harness(fetcher,values),vars={perPage:10,sort:['POPULARITY_DESC']};
 const [a,b]=await Promise.all([h.fetchList(vars),h.fetchList(vars)]);assert.equal(calls,1);assert.equal(a.media.length,1);assert.equal(b.media[0].id,1);
 const next=harness(fetcher,values);assert.equal(next.cachedList(vars).media[0].id,1);await next.fetchList(vars);assert.equal(calls,1);
});
test('cached metadata can be used on a network error but forced retry surfaces it',async()=>{
 const values=new Map(),vars={perPage:10};const h=harness(async()=>({ok:true,json:async()=>({data:{Page:{media:[make(1)]}}})}),values);await h.fetchList(vars);
 const saved=JSON.parse(values.get('yv_catalogue_final_v1'));for(const v of Object.values(saved))v.time=Date.now()-600000;values.set('yv_catalogue_final_v1',JSON.stringify(saved));
 const next=harness(async()=>({ok:false,status:503}),values);assert.equal((await next.fetchList(vars)).media[0].id,1);await assert.rejects(next.fetchList(vars,{refresh:true}),/503/);
});
test('every HTML page loads the final shared CSS and player page loads its local UI',()=>{
 const pages=fs.readdirSync(root).filter(f=>f.endsWith('.html'));assert.equal(pages.length,15);
 for(const f of pages){assert.match(read(f),/href="assets\/final\.css"/);if(f!=="offline.html")assert.match(read(f),/class="skip-link"/)}
 assert.match(read('watch.html'),/assets\/player-ui\.js/);assert.match(read('sw.js'),/assets\/player-ui\.js/);assert.match(read('sw.js'),/startsWith\('\/api\/'\)/);
 assert.match(read('index.html'),/Tuning in…/);assert.match(read('index.html'),/id="homePopular"/);assert.match(read('browse.html'),/id="searchRelated"/);assert.match(read('browse.html'),/id="searchTrailers"/);
});
test('search trailers precede result cards; the related list is keyboard-scrollable',()=>{
 const page=read('browse.html'),css=read('assets/final.css');
 assert.ok(page.indexOf('id="searchTrailers"')<page.indexOf('id="browseWorkspace"'));
 assert.match(page,/id="searchRelatedList" tabindex="0"/);
 assert.match(css,/#searchRelatedList\{[^}]*max-height:[^}]*overflow-y:auto/);
});
test('related season posters fit their own cards; idle chrome does not depend on hover or pointer focus',()=>{
 const css=read('assets/final.css'),ui=read('assets/player-ui.js');
 assert.match(css,/\.relation-grid \.card \.poster-wrap\{[^}]*width:100%[^}]*height:auto[^}]*aspect-ratio:2\/2\.85/);
 assert.match(css,/\.yv-player-frame\.is-playing\.controls-idle :is\(\.yv-controls,\.yv-player-shade\)\{[^}]*opacity:0;visibility:hidden;pointer-events:none/);
 assert.doesNotMatch(css,/\.yv-player-frame:focus-within \.yv-controls\{[^}]*!important/);
 assert.match(ui,/const IDLE_MS=2800/);
 assert.match(ui,/document\.addEventListener\('fullscreenchange'/);
});
