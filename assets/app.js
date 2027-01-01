(() => {
"use strict";
const CFG = window.YORUVERSE_CONFIG || {};
const ANILIST_API = CFG.ANILIST_API || "https://graphql.anilist.co";
const ANIVEXA_BASE = String(CFG.ANIVEXA_BASE_URL || "/api/anivexa").replace(/\/+$/,"");
const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const stripHTML = value => { const d=document.createElement("div"); d.innerHTML=String(value||"").replace(/<br\s*\/?>/gi," "); return d.textContent||""; };
const page = location.pathname.split("/").pop() || "index.html";
const params = new URLSearchParams(location.search);
const MEDIA_FIELDS = `id type isAdult title{romaji english native} coverImage{extraLarge large color} bannerImage format episodes status averageScore popularity season seasonYear genres description(asHtml:false) trailer{id site} siteUrl`;
const LIST_QUERY = `query($page:Int,$perPage:Int,$sort:[MediaSort],$season:MediaSeason,$seasonYear:Int,$search:String,$format:MediaFormat,$genre_in:[String],$averageScore_greater:Int,$status:MediaStatus){Page(page:$page,perPage:$perPage){pageInfo{hasNextPage total} media(type:ANIME,sort:$sort,season:$season,seasonYear:$seasonYear,search:$search,format:$format,genre_in:$genre_in,averageScore_greater:$averageScore_greater,status:$status,isAdult:false){${MEDIA_FIELDS}}}}`;
// Separate query keeps all existing metadata caches and other catalogue screens unchanged.
const FEATURED_QUERY = LIST_QUERY.replace('$status:MediaStatus)', '$status:MediaStatus,$startDate_greater:FuzzyDateInt,$startDate_lesser:FuzzyDateInt)').replace('status:$status,isAdult:false','status:$status,startDate_greater:$startDate_greater,startDate_lesser:$startDate_lesser,isAdult:false').replace(MEDIA_FIELDS,MEDIA_FIELDS+' startDate{year month day}');
const listQuery = vars => vars.startDate_greater!=null ? FEATURED_QUERY : LIST_QUERY;
const DETAIL_QUERY = `query($id:Int){Media(id:$id,type:ANIME,isAdult:false){${MEDIA_FIELDS} relations{edges{relationType(version:2) node{${MEDIA_FIELDS}}}}}}`;
const RECS_QUERY = `query($id:Int){Media(id:$id,type:ANIME,isAdult:false){recommendations(sort:RATING_DESC,perPage:10){nodes{mediaRecommendation{${MEDIA_FIELDS}}}}}}`;
function normalize(m){
 if(!m||m.isAdult===true||!m.id)return null;const img=m.coverImage||{};
 return {id:m.id,romaji:m.title?.romaji,english:m.title?.english,popularity:m.popularity||0,accent:/^#[0-9a-f]{6}$/i.test(img.color||"")?img.color:null,title:(m.title&&(m.title.english||m.title.romaji||m.title.native))||"Untitled",native:m.title?.native||"",poster:img.extraLarge||img.large||"",banner:m.bannerImage||img.extraLarge||img.large||"",heroBanner:typeof m.bannerImage==="string"?m.bannerImage:"",format:m.format||"—",episodes:m.episodes,status:({RELEASING:"Airing",FINISHED:"Finished",NOT_YET_RELEASED:"Upcoming",CANCELLED:"Cancelled",HIATUS:"On hiatus"})[m.status]||m.status||"",score:m.averageScore==null?null:Math.round(m.averageScore)/10,year:m.seasonYear||m.startDate?.year,startDate:m.startDate||null,season:m.season,genres:m.genres||[],synopsis:stripHTML(m.description),trailer:String(m.trailer?.site||"").toLowerCase()==="youtube"&&/^[A-Za-z0-9_-]{11}$/.test(m.trailer?.id||"")?m.trailer.id:null,url:m.siteUrl,relations:m.relations?.edges?.filter(e=>e.node?.type==="ANIME"&&!e.node.isAdult&&e.node.id!==m.id).map(e=>({type:e.relationType,node:normalize(e.node)})).filter(r=>r.node)||[]};
}
// Bounded metadata-only cache. No media URLs or provider episode responses.
const catalogueCacheKey="yv_catalogue_final_v1",catalogueFresh=5*60*1000,catalogueMaxAge=24*60*60*1000;
let catalogueCache=storeGet(catalogueCacheKey,{});if(!catalogueCache||typeof catalogueCache!=="object"||Array.isArray(catalogueCache))catalogueCache={};
const cataloguePending=new Map();
// Keep foreground catalogue requests responsive when a page has many shelves.
const catalogueQueue=[];let catalogueActive=0,catalogueRetryUntil=0;
function runCatalogue(work){
 return new Promise((resolve,reject)=>{
  const run=()=>{catalogueActive++;Promise.resolve().then(work).then(resolve,reject).finally(()=>{catalogueActive--;catalogueQueue.shift()?.()});};
  if(catalogueActive<3)run();else if(catalogueQueue.length<12)catalogueQueue.push(run);else reject(new Error('Too many pending requests. Please try again shortly.'));
 });
}
function cacheId(query,variables){return JSON.stringify([query,variables]);}
function validCatalogue(data){return !!(data&&(Array.isArray(data.Page?.media)||data.Media?.id!=null||Array.isArray(data.Media?.recommendations?.nodes)));}
function saveCatalogue(key,data,expires=null){catalogueCache[key]={time:Date.now(),data,expires};const entries=Object.entries(catalogueCache).filter(([,v])=>v&&Date.now()-v.time<catalogueMaxAge).sort((a,b)=>b[1].time-a[1].time).slice(0,18);let size=0;catalogueCache=Object.fromEntries(entries.filter(([k,v])=>{const bytes=k.length+JSON.stringify(v).length;if(size+bytes>750000)return false;size+=bytes;return true}));try{storeSet(catalogueCacheKey,catalogueCache)}catch{}}
async function gql(query,variables={},opts={}){
 const key=cacheId(query,variables),cached=catalogueCache[key],age=Date.now()-(cached?.time||0),usable=()=>validCatalogue(cached?.data)&&(cached.expires==null||cached.expires>Date.now());
 if(!opts.refresh&&age<catalogueFresh&&usable())return cached.data;
 if(cataloguePending.has(key))return cataloguePending.get(key);
 const work=runCatalogue(async()=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
   if(catalogueRetryUntil>Date.now())throw new Error("Too many requests. Please try again shortly.");
   const res=await fetch(ANILIST_API,{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({query,variables}),signal:controller.signal});
   if(res.status===429){const retry=res.headers?.get?.("Retry-After"),seconds=Number(retry),ms=retry&&Number.isFinite(seconds)?seconds*1000:retry?Date.parse(retry)-Date.now():60000;catalogueRetryUntil=Date.now()+Math.max(1000,Number.isFinite(ms)?ms:60000);}
   if(!res.ok)throw new Error(res.status===429?"Too many requests. Please try again shortly.":"Could not load anime listings ("+res.status+")");
   const json=await res.json();if(json.errors?.length)throw new Error(json.errors[0].message||"AniList error");
   if(!validCatalogue(json.data))throw new Error("No catalogue data returned");
   const control=res.headers?.get?.("Cache-Control")||"",maxAge=control.match(/(?:^|,)\s*max-age=(\d+)/i);
   if(!/\b(?:no-store|no-cache)\b/i.test(control)&&(!maxAge||Number(maxAge[1])>0)){
    saveCatalogue(key,json.data,maxAge?Date.now()+Math.min(catalogueFresh,Number(maxAge[1])*1000):null);
   }else{delete catalogueCache[key];try{storeSet(catalogueCacheKey,catalogueCache)}catch{}}
   return json.data;
  }catch(e){if(!opts.refresh&&age<catalogueMaxAge&&usable())return cached.data;throw e.name==="AbortError"?new Error("Catalogue request timed out"):e}
  finally{clearTimeout(timer)}
 });cataloguePending.set(key,work);try{return await work}finally{cataloguePending.delete(key)}
}
function listVariables(vars={}){return {page:1,perPage:24,sort:["TRENDING_DESC"],...vars}}
function cachedList(vars={}){const v=catalogueCache[cacheId(listQuery(vars),listVariables(vars))];return v&&Date.now()-v.time<catalogueMaxAge&&(v.expires==null||v.expires>Date.now())&&Array.isArray(v.data?.Page?.media)?{media:v.data.Page.media.map(normalize).filter(Boolean),pageInfo:v.data.Page.pageInfo||{}}:null}
async function fetchList(vars={},opts={}){const d=await gql(listQuery(vars),listVariables(vars),opts);return {media:(d.Page?.media||[]).map(normalize).filter(Boolean),pageInfo:d.Page?.pageInfo||{}};}
async function fetchDetail(id,opts={}){const d=await gql(DETAIL_QUERY,{id:Number(id)},opts);const m=normalize(d.Media);if(!m)throw new Error("Title not available");return m;}
async function fetchRecs(id){const d=await gql(RECS_QUERY,{id:Number(id)});return (d.Media?.recommendations?.nodes||[]).map(n=>normalize(n.mediaRecommendation)).filter(Boolean);}
function storeGet(key,fallback=[]){try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function storeSet(key,value){localStorage.setItem(key,JSON.stringify(value))}
function toast(message){let wrap=$("#toastWrap");if(!wrap){wrap=document.createElement("div");wrap.id="toastWrap";wrap.className="toast-wrap";document.body.append(wrap)}const el=document.createElement("div");el.className="toast";el.innerHTML=`<span class="tdot"></span>${escapeHTML(message)}`;wrap.append(el);setTimeout(()=>{el.classList.add("leaving");setTimeout(()=>el.remove(),250)},2400)}
/* PRISM interface features. All playback code remains outside this block. */
const prismTitles=new Map();
const safeArtwork=u=>{if(typeof u!=="string"||!u.trim())return "assets/hero-night.webp";try{const url=new URL(u,location.href);return ['http:','https:'].includes(url.protocol)?url.href:'assets/hero-night.webp'}catch{return 'assets/hero-night.webp'}};
// Keep artwork scoped to its title. Missing and malformed URLs are not
// replaced with an unrelated title's picture.
function artworkURL(u){
 if(typeof u!=="string"||!u.trim())return "";
 try{const url=new URL(u,location.href);return ['http:','https:'].includes(url.protocol)?url.href:""}catch{return ""}
}
function artURLs(...values){return [...new Set(values.map(artworkURL).filter(Boolean))]}
function titleArtwork(item,selection={}){
 return {poster:artURLs(selection.poster,item.poster),backdrop:artURLs(selection.backdrop,selection.banner,item.heroBanner,selection.poster,item.poster)};
}
const ART_SELECTION_KEY="yv_art_selection_v1";
function rememberArtSelection(link){
 if(!link)return;
 try{
  const url=new URL(link.href,location.href),id=url.searchParams.get("id");
  if(url.origin!==location.origin||!url.pathname.endsWith("/detail.html")||!id)return;
  const item=prismTitles.get(String(id));
  if(!item)return;
  const heroSlide=link.closest(".hero-slide"),heroCard=heroSlide?$("#heroDots .orbit-poster.active img"):null;
  const shown=link.querySelector("img.poster")||heroCard;
  const displayed=shown?.getAttribute("src");
  const poster=displayed&&artworkURL(displayed)!==artworkURL("assets/hero-night.webp")?artworkURL(displayed):item.poster;
  const actualArt=heroSlide?.querySelector(".backdrop img.art-ready");
  sessionStorage.setItem(ART_SELECTION_KEY,JSON.stringify({id:String(id),poster,banner:item.heroBanner,backdrop:actualArt?.getAttribute("src")||"",time:Date.now()}));
 }catch{}
}
function selectedArt(id){
 try{const x=JSON.parse(sessionStorage.getItem(ART_SELECTION_KEY)||"null");return x&&String(x.id)===String(id)&&Date.now()-x.time<30*60*1000?x:{}}catch{return {}}
}
// Classify original resolution for diagnostics only. Both native and
// upscaled images fill the background without distorting their aspect ratio.
function artFit(img,host){
 const w=img.naturalWidth,h=img.naturalHeight,bounds=host.getBoundingClientRect();
 if(!w||!h)return "empty";
 return Math.max(bounds.width/w,bounds.height/h)<=1?"native":"upscaled";
}
function sizeTitleArt(img,host){
 const w=img.naturalWidth,h=img.naturalHeight;if(!w||!h)return;
 host.dataset.artOrientation=w<h?"portrait":w/h<1.4?"square":"landscape";
 host.dataset.artQuality=artFit(img,host);
}
function loadTitleArt(host,urls,{high=false,onReady}={}){
 if(!host)return;
 const img=host.querySelector("img");if(!img)return;
 const sources=artURLs(...urls);let pos=0;
 const refresh=()=>{if(img.complete&&img.naturalWidth)sizeTitleArt(img,host)};
 const tryNext=()=>{
  img.classList.remove("art-ready");
  if(pos>=sources.length){host.dataset.artQuality="empty";img.removeAttribute("src");return}
  host.dataset.artQuality="loading";img.src=sources[pos++];
 };
 img.onload=()=>{refresh();img.classList.add("art-ready");onReady?.(img.currentSrc||img.src,host.dataset.artQuality)};
 img.onerror=tryNext;img.fetchPriority=high?"high":"low";tryNext();
 return refresh;
}
function loadTitlePoster(img,urls){
 if(!img)return;let index=0;const sources=artURLs(...urls);
 const next=()=>{if(index<sources.length){img.src=sources[index++]}else{img.onerror=null;img.src="assets/hero-night.webp"}};
 img.onerror=next;next();
}
function featureWindow(now=new Date()){
 const today=new Date(now.getFullYear(),now.getMonth(),now.getDate()),lower=new Date(today),upper=new Date(today);
 lower.setDate(lower.getDate()-180);upper.setDate(upper.getDate()+1);
 const fuzzy=d=>d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate();
 return {startDate_greater:fuzzy(lower),startDate_lesser:fuzzy(upper)};
}
function recentFeatures(items,range){
 return items.filter(m=>{
  const d=m.startDate;if(m.status!=="Airing"||!d?.year||!d.month||!d.day||!m.poster&&!m.heroBanner)return false;
  const date=new Date(d.year,d.month-1,d.day);
  if(date.getFullYear()!==d.year||date.getMonth()!==d.month-1||date.getDate()!==d.day)return false;
  const value=d.year*10000+d.month*100+d.day;
  return value>range.startDate_greater&&value<range.startDate_lesser;
 });
}
function remember(item){if(item?.id!=null)prismTitles.set(String(item.id),item);return item}
function icon(name){
 const paths={bookmark:'<path d="M6 4h12v17l-6-4-6 4z"/>',check:'<path d="m5 12 4 4L19 6"/>',lens:'<circle cx="11" cy="11" r="5"/><path d="m15 15 5 5M11 2v3M2 11h3M11 17v3M17 11h3"/>',arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',play:'<path d="m8 5 12 7-12 7z" fill="currentColor" stroke="none"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>'};
 return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||''}</svg>`;
}
let savedRaw=null,savedSet=new Set();
function saved(id){try{const raw=localStorage.getItem('yv_list')||'[]';if(raw!==savedRaw){savedSet=new Set((JSON.parse(raw)||[]).map(x=>String(x.id)));savedRaw=raw;}return savedSet.has(String(id));}catch{return false;}}
function saveButton(item,wide=false){const yes=saved(item.id);return `<button type="button" class="prism-save ${wide?'btn btn-ghost prism-save-wide':''} ${yes?'saved':''}" data-save-id="${escapeHTML(item.id)}" data-save-wide="${wide}" aria-pressed="${yes}" aria-label="${yes?'Remove from':'Add to'} My List: ${escapeHTML(item.title)}" title="${yes?'Remove from My List':'Save to My List'}">${icon(yes?'check':'bookmark')}${wide?`<span>${yes?'Saved':'My List'}</span>`:''}</button>`}
function syncSaved(){
 const list=storeGet('yv_list',[]),badge=$('#listBadge');if(badge){badge.hidden=!list.length;badge.textContent=list.length}
 $$('[data-save-id]').forEach(b=>{const yes=list.some(x=>String(x.id)===b.dataset.saveId),item=prismTitles.get(b.dataset.saveId)||list.find(x=>String(x.id)===b.dataset.saveId);b.classList.toggle('saved',yes);b.setAttribute('aria-pressed',String(yes));b.setAttribute('aria-label',(yes?'Remove from':'Add to')+' My List'+(item?': '+item.title:''));b.title=yes?'Remove from My List':'Save to My List';if(!b.classList.contains('collection-remove'))b.innerHTML=icon(yes?'check':'bookmark')+(b.dataset.saveWide==='true'?'<span>'+(yes?'Saved':'My List')+'</span>':'')});
}
function toggleSaved(id){
 const list=storeGet('yv_list',[]),i=list.findIndex(x=>String(x.id)===String(id)),item=prismTitles.get(String(id));if(i<0&&!item)return;
 const next=i>=0?list.filter(x=>String(x.id)!==String(id)):[{id:item.id,title:item.title,poster:item.poster,year:item.year,score:item.score,format:item.format,status:item.status,genres:item.genres,episodes:item.episodes,banner:item.banner,synopsis:item.synopsis,trailer:item.trailer},...list];
 try{storeSet('yv_list',next);toast(i>=0?'Removed from My List':'Saved to My List');syncSaved();if(page==='my-list.html')loadListPage()}catch{toast('Could not save on this device.')}
}
function watchHref(item){return `watch.html?animeId=${encodeURIComponent(item.id)}&title=${encodeURIComponent(item.title||'')}${item.trailer?'&trailer='+encodeURIComponent(item.trailer):''}`}
function prismFacts(item){return [item.year,item.format,item.episodes?item.episodes+' episodes':null,item.status].filter(Boolean).map(x=>`<span>${escapeHTML(x)}</span>`).join('')}
function prismGenres(item){return (item.genres||[]).slice(0,4).map(x=>`<span class="prism-tag">${escapeHTML(x)}</span>`).join('')}
function ensureDialog(id,cls,title){
 let d=document.getElementById(id);
 if(!d){d=document.createElement('dialog');d.id=id;d.className='prism-dialog '+cls;d.setAttribute('aria-label',title);document.body.append(d);
 d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-prism-close]'))d.close()});d.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();d.close()}});d.addEventListener('close',()=>{if(!document.querySelector('.prism-dialog[open]'))document.body.classList.remove('prism-modal-open')});}
 return d;
}
function showDialog(d){if(d.open)return;d.showModal();document.body.classList.add('prism-modal-open')}
function closeBtn(){return `<button type="button" class="prism-close" data-prism-close aria-label="Close">${icon('close')}</button>`}
function openPreview(id){
 const item=prismTitles.get(String(id));if(!item)return;
 const d=ensureDialog('prismPreview','prism-preview','Anime quick preview');
 d.innerHTML=`<div class="preview-backdrop"><img src="${escapeHTML(safeArtwork(item.banner||item.poster))}" alt="">${closeBtn()}</div><div class="preview-content"><img class="preview-poster" src="${escapeHTML(safeArtwork(item.poster))}" alt=""><div class="preview-info"><div class="preview-facts">${item.score!=null?`<span class="prism-score">★ ${Number(item.score).toFixed(1)}</span>`:''}${prismFacts(item)}</div><h2>${escapeHTML(item.title)}</h2><div class="prism-tags">${prismGenres(item)}</div><p class="preview-description">${escapeHTML(item.synopsis||'Synopsis unavailable.')}</p><div class="preview-actions"><a class="btn btn-primary" href="${escapeHTML(watchHref(item))}">${icon('play')} Open cinema</a><a class="btn btn-ghost" href="detail.html?id=${encodeURIComponent(item.id)}">Full details ${icon('arrow')}</a>${saveButton(item,true)}</div></div></div>`;
 showDialog(d);
}
function openOrbit(){
 const d=ensureDialog('prismOrbit','prism-orbit','Discovery orbit');
 if(d.open)return;
 d.innerHTML=`<header class="orbit-head"><div><h2>Discovery orbit</h2><p>Choose a genre, then explore six titles around the orbit.</p></div>${closeBtn()}</header><div class="orbit-filter"><label for="orbitGenre">Explore</label><select id="orbitGenre"><option value="">Trending</option>${['Action','Adventure','Fantasy','Comedy','Romance','Mystery','Sci-Fi','Sports','Drama','Supernatural'].map(g=>`<option>${g}</option>`).join('')}</select><button type="button" class="btn btn-ghost" id="orbitRefresh">New picks</button></div><div class="orbit-stage"><div class="orbit-map"><div class="orbit-guide" aria-hidden="true"></div><div class="orbit-center" id="orbitCenter"></div><div id="orbitNodes" class="orbit-nodes"></div></div><div class="orbit-detail" id="orbitDetail" role="status"><p>Loading titles…</p></div></div>`;
 showDialog(d);
 let items=[],selected=0,serial=0,offset=0;d.addEventListener("close",()=>{serial++},{once:true});
 function select(i){
  if(!items[i])return;selected=i;const m=items[i];d.style.setProperty('--orbit-accent',m.accent||'#b3a6ff');
  $('#orbitCenter',d).innerHTML=`<img src="${escapeHTML(safeArtwork(m.poster))}" alt="">`;
  $$('[data-orbit-index]',d).forEach((b,j)=>{b.classList.toggle('active',i===j);b.setAttribute('aria-pressed',String(i===j))});
  $('#orbitDetail',d).innerHTML=`<div class="orbit-detail-art"><img src="${escapeHTML(safeArtwork(m.banner||m.poster))}" alt=""></div><div class="preview-facts">${m.score!=null?`<span class="prism-score">★ ${Number(m.score).toFixed(1)}</span>`:''}${prismFacts(m)}</div><h3>${escapeHTML(m.title)}</h3><div class="prism-tags">${prismGenres(m)}</div><p>${escapeHTML(m.synopsis||'Synopsis unavailable.')}</p><div class="preview-actions"><a class="btn btn-primary" href="detail.html?id=${encodeURIComponent(m.id)}">Explore title ${icon('arrow')}</a>${saveButton(m,true)}</div>`;
 }
 function render(pool){items=pool.slice(offset,offset+6);if(!items.length){offset=0;items=pool.slice(0,6)}if(!items.length){$('#orbitNodes',d).innerHTML='';$('#orbitCenter',d).innerHTML='';$('#orbitDetail',d).innerHTML='<p>No matching titles returned.</p>';return}
  $('#orbitNodes',d).innerHTML=items.map((m,i)=>{remember(m);const angle=2*Math.PI*i/items.length-Math.PI/2;return `<button type="button" class="orbit-node" data-orbit-index="${i}" aria-pressed="false" aria-label="Select ${escapeHTML(m.title)}" title="${escapeHTML(m.title)}" style="--ox:${(50+34*Math.cos(angle)).toFixed(2)}%;--oy:${(50+34*Math.sin(angle)).toFixed(2)}%"><img src="${escapeHTML(safeArtwork(m.poster))}" alt=""><span>${escapeHTML(m.title)}</span></button>`}).join('');select(0);
 }
 let pool=[];
 async function fetchOrbit(){const n=++serial;offset=0;const genre=$('#orbitGenre',d).value;$('#orbitDetail',d).innerHTML='<p>Loading titles…</p>';$('#orbitNodes',d).innerHTML='';$('#orbitCenter',d).innerHTML='';$('#orbitRefresh',d).disabled=true;try{const res=await fetchList({perPage:24,sort:['TRENDING_DESC'],...(genre?{genre_in:[genre]}:{})});if(n!==serial||!d.open)return;pool=res.media.filter(Boolean);render(pool);$('#orbitRefresh',d).disabled=pool.length<=6;}catch{if(n===serial&&d.open){$('#orbitDetail',d).innerHTML='<p>Catalogue unavailable. Change genre or retry.</p>';$('#orbitRefresh',d).disabled=false;pool=[];}}}
 $('#orbitGenre',d).onchange=fetchOrbit;$('#orbitRefresh',d).onclick=()=>{if(pool.length){offset=(offset+6)%pool.length;render(pool)}else fetchOrbit()};$('#orbitNodes',d).onclick=e=>{const b=e.target.closest('[data-orbit-index]');if(b)select(Number(b.dataset.orbitIndex))};fetchOrbit();
}
const commandPages=[['Home','index.html'],['Discover anime','browse.html'],['Release calendar','schedule.html'],['My List','my-list.html'],['Watch history','history.html'],['Profile','profile.html'],['Settings','settings.html'],['Community','community.html']];
function openCommand(){
 const d=ensureDialog('prismCommand','prism-command','Search and navigate');
 if(d.open)return;
 d.innerHTML=`<div class="command-head">${icon('search')}<input id="commandInput" type="search" placeholder="Find anime or jump to a page…" aria-label="Search titles and pages" autocomplete="off">${closeBtn()}</div><div id="commandResults" class="command-results"></div><div class="command-footer"><span>↑ ↓ Select</span><span>Enter Open</span><span>Esc Close</span></div>`;
 let timer,request=0,active=0;
 const input=$('#commandInput',d),results=$('#commandResults',d);
 function rows(titles=[],loading=false){const q=input.value.trim().toLowerCase();const pages=commandPages.filter(x=>!q||x[0].toLowerCase().includes(q));const local=[...storeGet('yv_list',[]),...storeGet('yv_history',[])].filter((x,i,a)=>a.findIndex(y=>String(y.id)===String(x.id))===i).filter(x=>!q||x.title.toLowerCase().includes(q)).slice(0,4);
 results.innerHTML=(pages.length?`<h3>Pages</h3>${pages.map(x=>`<a class="command-row" href="${x[1]}"><span>${escapeHTML(x[0])}</span>${icon('arrow')}</a>`).join('')}`:'')+(local.length?`<h3>Saved &amp; recent</h3>${local.map(m=>`<a class="command-row" href="detail.html?id=${encodeURIComponent(m.id)}"><img src="${escapeHTML(safeArtwork(m.poster))}" alt=""><span>${escapeHTML(m.title)}</span>${icon('arrow')}</a>`).join('')}`:'')+(titles.length?`<h3>Anime</h3>${titles.map(m=>`<a class="command-row" href="detail.html?id=${encodeURIComponent(m.id)}"><img src="${escapeHTML(safeArtwork(m.poster))}" alt=""><span>${escapeHTML(m.title)}</span>${icon('arrow')}</a>`).join('')}`:'')+(loading?'<p class="command-note">Searching catalogue…</p>':'')+(q?`<a class="command-row" href="browse.html?q=${encodeURIComponent(input.value.trim())}">See all results ${icon('arrow')}</a>`:'');active=0;highlight();}
 function highlight(scroll=false){const a=$$('.command-row',results);a.forEach((el,i)=>el.classList.toggle('command-active',i===active));if(scroll)a[active]?.scrollIntoView({block:'nearest'});}
 input.addEventListener('input',()=>{clearTimeout(timer);const n=++request,q=input.value.trim();rows([],q.length>=2);if(q.length<2)return;timer=setTimeout(async()=>{try{const res=await fetchList({search:q,perPage:6,sort:['SEARCH_MATCH']});if(d.open&&n===request)rows(res.media.filter(Boolean))}catch{if(d.open&&n===request)rows()}},350)});
 input.addEventListener('keydown',e=>{const a=$$('.command-row',results);if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(a.length){active=(active+(e.key==='ArrowDown'?1:-1)+a.length)%a.length;highlight(true)}}else if(e.key==='Enter'){e.preventDefault();a[active]?.click()}});
 d.addEventListener('close',()=>{clearTimeout(timer);request++},{once:true});showDialog(d);rows();input.focus();
}
function setupPrism(){
 document.addEventListener("click",e=>rememberArtSelection(e.target.closest("a[href]")),true);
 document.addEventListener("error",e=>{const img=e.target;if(img instanceof HTMLImageElement&&img.closest(".prism-dialog")&&!img.dataset.prismFallback){img.dataset.prismFallback="1";img.src="assets/hero-night.webp"}},true);
 $('#orbitOpen')?.addEventListener('click',openOrbit);$('#commandOpen')?.addEventListener('click',openCommand);
 document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('.prism-dialog[open]')){e.preventDefault();openCommand()}});
 document.addEventListener('click',e=>{const save=e.target.closest('[data-save-id]');if(save){e.preventDefault();toggleSaved(save.dataset.saveId);return}const preview=e.target.closest('[data-preview-id]');if(preview){e.preventDefault();openPreview(preview.dataset.previewId);return}});
 window.addEventListener('storage',e=>{if(e.key==='yv_list'){syncSaved();if(page==='my-list.html')loadListPage()}});
 const light=$('#cinemaLighting');if(light){const set=value=>{document.body.classList.toggle('prism-lighting',value);light.setAttribute('aria-pressed',String(value));try{localStorage.setItem('yv_prism_lighting',String(value))}catch{}};let initial=false;try{initial=localStorage.getItem('yv_prism_lighting')==='true'}catch{}set(initial);light.addEventListener('click',()=>set(light.getAttribute('aria-pressed')!=='true'));}
}

function cardHTML(item){
 if(!item)return "";remember(item);
 return `<article class="card prism-card" data-anime="${escapeHTML(item.id)}"><a class="prism-card-link" href="detail.html?id=${encodeURIComponent(item.id)}" aria-label="Open ${escapeHTML(item.title)}"><div class="poster-wrap"><div class="poster-skel"></div><img class="poster" loading="lazy" src="${escapeHTML(safeArtwork(item.poster))}" alt="${escapeHTML(item.title)} poster" decoding="async" onerror="this.onerror=null;this.src='assets/hero-night.webp'"><span class="status-tag">${escapeHTML(item.status||item.format)}</span><div class="poster-shade"></div><div class="poster-info">${item.score!=null?`<span class="prism-score">★ ${Number(item.score).toFixed(1)}</span>`:''}<div class="poster-meta">${escapeHTML(item.format||"Anime")}${item.episodes?` · ${item.episodes} ep`:''}</div></div><div class="scrub"><span style="width:${Math.min(100,Math.max(0,(item.score||0)*10))}%"></span></div></div><div class="card-info"><h4>${escapeHTML(item.title)}</h4><div class="card-sub"><span>${escapeHTML(item.year||"Anime")}</span><span>·</span><span>${escapeHTML(item.format||"Series")}</span></div></div></a><div class="prism-card-actions">${saveButton(item)}<button type="button" class="prism-preview-btn" data-preview-id="${escapeHTML(item.id)}" aria-label="Quick preview: ${escapeHTML(item.title)}" title="Quick preview">${icon('lens')}</button></div></article>`;
}
function cards(items){return items.length?items.map(cardHTML).join(""):`<div class="status-line">No titles found for this selection. Try another search.</div>`}
function showStatus(el,message,error=false){if(el)el.innerHTML=`<div class="status-line${error?" error":""}">${escapeHTML(message)}</div>`}
function skeletons(n=8){return Array.from({length:n},()=>'<div class="poster-skeleton"></div>').join("")}
function titleLink(id){location.href=`detail.html?id=${encodeURIComponent(id)}`}
function goWatch(id,title,trailer){location.href=`watch.html?animeId=${encodeURIComponent(id)}&title=${encodeURIComponent(title||"")}${trailer?`&trailer=${encodeURIComponent(trailer)}`:""}`}
function initChrome(){
 const nav = `
 <nav class="topnav">
  <a class="brand" href="index.html" aria-label="YoruVerse home"><span class="brand-mark"><img src="assets/icon.svg" alt=""></span><span class="wordmark">Yoru<span>Verse</span></span></a>
  <div class="primary-nav"><a href="index.html" data-nav="index.html">Home</a><a href="browse.html" data-nav="browse.html">Discover</a><a href="schedule.html" data-nav="schedule.html">Schedule</a><a href="community.html" data-nav="community.html">Community</a></div>
  <div class="nav-center"><div class="search-shell"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg><input type="search" id="globalSearch" aria-label="Search anime titles" placeholder="Search anime titles…" autocomplete="off"><button type="button" class="command-launch" id="commandOpen" title="Search and navigate (Ctrl+K)" aria-label="Open command search">Ctrl K</button><button class="go" id="globalSearchGo" aria-label="Search">➜</button><div class="suggest-panel" id="suggestPanel"></div></div></div>
  <div class="nav-actions"><button class="nav-icon-btn menu-btn" id="siteMapBtn" aria-label="Open site map" aria-expanded="false" aria-controls="siteMapPanel">☰</button><a class="nav-icon-btn" href="my-list.html"><span>▤</span><span class="label">My List</span><span class="badge" id="listBadge" hidden>0</span></a></div>
 </nav>
 <aside class="site-map-panel" id="siteMapPanel"><div class="site-map-head"><h2>Explore YoruVerse</h2><button id="siteMapClose" aria-label="Close">×</button></div>
 <div class="site-map-group"><h3>Discover</h3><div class="site-map-links"><a href="index.html">Home</a><a href="browse.html">Browse all</a><a href="browse.html?sort=TRENDING_DESC">Trending</a><a href="browse.html?sort=SCORE_DESC">Top rated</a><a href="browse.html?format=MOVIE">Anime movies</a></div></div>
 <div class="site-map-group"><h3>Watch & follow</h3><div class="site-map-links"><a href="watch.html">Anime player</a><a href="schedule.html">Release schedule</a><a href="my-list.html">My list</a><a href="history.html">Watch history</a></div></div>
 <div class="site-map-group"><h3>Your space</h3><div class="site-map-links"><a href="profile.html">Profile</a><a href="settings.html">Settings</a><a href="community.html">Community</a></div></div>
 <div class="site-map-group"><h3>Information</h3><div class="site-map-links"><a href="about.html">About</a><a href="help.html">Help center</a><a href="terms.html">Terms</a><a href="privacy.html">Privacy</a></div></div></aside>
 <div class="aurora" id="aurora"></div><div class="grain"></div><div class="timecode"><span class="dot"></span><span id="timecodeText">ON AIR · --:--:--</span></div>`;
 const host=$("#siteHeader");if(host){host.innerHTML=nav;[".aurora",".grain",".timecode"].forEach(q=>{const layer=host.querySelector(q);if(layer)document.body.append(layer)})}
 const foot=$("#siteFooter");if(foot)foot.innerHTML=`<footer><div class="footer-inner"><div class="footer-brand"><div class="fb-title">YoruVerse</div><p>Your after-hours anime guide. Discover titles, explore trailers, and keep your watchlist ready for the next midnight marathon.</p></div><div class="footer-cols"><div class="footer-col"><h5>Explore</h5><a href="browse.html">Browse anime</a><a href="schedule.html">Release schedule</a><a href="my-list.html">My list</a></div><div class="footer-col"><h5>YoruVerse</h5><a href="about.html">About us</a><a href="help.html">Help center</a><a href="privacy.html">Privacy</a><a href="terms.html">Terms of use</a></div></div></div><div class="footer-bottom"><span>© ${new Date().getFullYear()} YoruVerse · MIDNIGHT BROADCAST</span><span>Anime and artwork belong to their respective rights holders.</span></div></footer>`;
 $$("#siteHeader [data-nav]").forEach(a=>{if(a.dataset.nav===page){a.classList.add("active");a.setAttribute("aria-current","page")}});
 const map=$("#siteMapPanel"),mapBtn=$("#siteMapBtn");const setMap=open=>{map?.classList.toggle("open",open);mapBtn?.setAttribute("aria-expanded",String(open))};mapBtn?.addEventListener("click",()=>setMap(!map?.classList.contains("open")));$("#siteMapClose")?.addEventListener("click",()=>{setMap(false);mapBtn?.focus()});document.addEventListener("click",e=>{if(map&&!e.target.closest("#siteMapPanel")&&!e.target.closest("#siteMapBtn"))setMap(false)});document.addEventListener("keydown",e=>{if(e.key==="Escape"&&map?.classList.contains("open")){setMap(false);mapBtn?.focus()}});
 const badge=$("#listBadge");if(badge){const count=storeGet("yv_list",[]).length;badge.hidden=!count;badge.textContent=count}
 const inp=$("#globalSearch"),go=$("#globalSearchGo"),panel=$("#suggestPanel");
 const run=()=>{const q=inp?.value.trim();if(q)location.href=`browse.html?q=${encodeURIComponent(q)}`};
 go?.addEventListener("click",run);inp?.addEventListener("keydown",e=>{if(e.key==="Enter")run()});
 let timer;inp?.addEventListener("input",()=>{clearTimeout(timer);const q=inp.value.trim();if(!panel)return;if(q.length<2){panel.classList.remove("open");panel.innerHTML="";return}timer=setTimeout(async()=>{try{const {media}=await fetchList({search:q,perPage:5,sort:["SEARCH_MATCH"]});if(inp.value.trim()!==q)return;panel.innerHTML=media.length?media.slice(0,5).map(m=>`<a class="suggest-item" href="detail.html?id=${m.id}"><img src="${escapeHTML(m.poster)}" alt=""><div><div class="si-title">${escapeHTML(m.title)}</div><div class="si-meta">${escapeHTML(m.year||"Anime")} · ${escapeHTML(m.format)}</div></div></a>`).join(""):`<div class="suggest-empty">No titles found</div>`;panel.classList.add("open")}catch{if(inp.value.trim()!==q)return;panel.innerHTML='<div class="suggest-empty">Search is temporarily unavailable.</div>';panel.classList.add("open")}},350)});
 document.addEventListener("click",e=>{if(!e.target.closest(".search-shell"))panel?.classList.remove("open")});
 document.addEventListener("keydown",e=>{if(e.key==="/"&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!/input|textarea|select/i.test(document.activeElement?.tagName||"")){e.preventDefault();inp?.focus()}if(e.key==="Escape")panel?.classList.remove("open")});
 const t=$("#timecodeText");if(t){let clockTimer;const clock=()=>{t.textContent="ON AIR · "+new Date().toLocaleTimeString([], {hour12:false})};const updateClock=()=>{clearInterval(clockTimer);if(!document.hidden){clock();clockTimer=setInterval(clock,1000)}};document.addEventListener("visibilitychange",updateClock);window.addEventListener("pagehide",()=>clearInterval(clockTimer));window.addEventListener("pageshow",updateClock);updateClock()}
}
function renderFeatured(items,label="Featured anime"){
 const hero=$("#hero"),track=$("#heroTrack"),dots=$("#heroDots"),fallback=$("#heroSkel"),pause=$("#heroPause"),prev=$("#heroPrev"),next=$("#heroNext");
 if(!hero||!track||!dots)return;
 const featured=items.filter(Boolean).slice(0,5).map(remember);
 if(!featured.length){$("#heroLoadStatus").textContent="Featured titles are temporarily unavailable. Explore the catalogue instead.";prev.hidden=true;next.hidden=true;return}
 track.innerHTML=featured.map((m,i)=>`<article class="hero-slide ${i===0?"active":""}" data-hero-slide="${i}" aria-hidden="${i!==0}"><div class="backdrop" data-art-quality="loading"><img data-hero-art alt="" decoding="async"></div><div class="scrim"></div><div class="hero-content"><span class="hero-eyebrow"><span class="dot"></span> ${escapeHTML(label)}</span><h1 class="hero-title ${m.title.length>95?"extra-long":m.title.length>55?"long-title":""}">${escapeHTML(m.title)}</h1><div class="hero-meta"><span class="pill">${escapeHTML(m.format)}</span><span class="pill">${escapeHTML(m.year||"Anime")}</span><span class="pill">${escapeHTML(m.status||"")}</span><span class="pill score">★ ${m.score??"—"}</span></div><p class="hero-blurb">${escapeHTML(m.synopsis||"Discover more about this title.")}</p><div class="hero-ctas"><a class="btn btn-primary" href="detail.html?id=${m.id}">Explore anime <span aria-hidden="true">→</span></a><a class="btn btn-ghost" href="${escapeHTML(watchHref(m))}">${icon("play")} Open cinema</a>${saveButton(m,true)}</div></div></article>`).join("");
 dots.innerHTML=featured.map((m,i)=>`<button type="button" class="orbit-poster ${i===0?"active":""}" data-dot="${i}" aria-label="Show ${escapeHTML(m.title)}" aria-pressed="${i===0}"><img alt="" decoding="async"><span class="orbit-poster-title">${escapeHTML(m.title)}</span></button>`).join("");
 const slides=$$("[data-hero-slide]",track),tabs=$$("[data-dot]",dots);
 tabs.forEach((tab,i)=>loadTitlePoster(tab.querySelector("img"),artURLs(featured[i].poster,featured[i].heroBanner)));
 fallback.hidden=true;hero.dataset.ready="true";$("#prismReel").hidden=false;prev.hidden=slides.length<2;next.hidden=slides.length<2;pause.hidden=slides.length<2;
 let index=0,userPaused=false,hovered=false,focused=false,timer;
 const automatic=()=>window.YoruMotion ? window.YoruMotion.full() : !matchMedia("(prefers-reduced-motion: reduce)").matches;
 const artRefresh=new Map();
 function loadArt(i,high=false){
  if(artRefresh.has(i))return;
  const host=slides[i]?.querySelector(".backdrop");
  artRefresh.set(i,loadTitleArt(host,titleArtwork(featured[i]).backdrop,{high}));
 }
 let resizeFrame;
 window.addEventListener("resize",()=>{cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(()=>artRefresh.forEach(refresh=>refresh?.()))},{passive:true});
 function activate(n){
  index=(n+slides.length)%slides.length;
  $("#reelCount").textContent=(index+1)+" / "+slides.length;
  hero.style.setProperty("--hero-accent",featured[index].accent||"#9b86ff");
  slides.forEach((x,i)=>{x.classList.toggle("active",i===index);x.setAttribute("aria-hidden",String(i!==index));x.inert=i!==index});
  tabs.forEach((x,i)=>{
   const theta=2*Math.PI*(i-index)/tabs.length,depth=(Math.cos(theta)+1)/2;
   x.classList.toggle("active",i===index);x.setAttribute("aria-pressed",String(i===index));
   x.style.setProperty("--orbit-x",Math.sin(theta).toFixed(4));
   x.style.setProperty("--orbit-y",((1-depth)*-1).toFixed(4));
   x.style.setProperty("--orbit-scale",(0.53+depth*0.47).toFixed(4));
   x.style.setProperty("--orbit-turn",(-Math.sin(theta)*22).toFixed(2)+"deg");
   x.style.setProperty("--orbit-depth",String(10+Math.round(depth*20)));
   x.style.setProperty("--orbit-shade",((1-depth)*.46).toFixed(3));
  });
  loadArt(index,true);
  if(slides.length>1)loadArt((index+1)%slides.length);
 }
 function schedule(){clearTimeout(timer);hero.classList.remove("reel-running");if(automatic()&&!userPaused&&!hovered&&!focused&&!document.hidden&&slides.length>1){void hero.offsetWidth;hero.classList.add("reel-running");timer=setTimeout(()=>{activate(index+1);schedule()},8000)}}
 function manual(n){activate(n);schedule()}
 function update(){pause.disabled=!automatic();pause.textContent=userPaused||!automatic()?"▶︎":"Ⅱ";pause.setAttribute("aria-label",userPaused||!automatic()?"Resume featured carousel":"Pause featured carousel");schedule()}
 prev.onclick=()=>manual(index-1);next.onclick=()=>manual(index+1);dots.onclick=e=>{const b=e.target.closest("[data-dot]");if(b)manual(Number(b.dataset.dot))};
 pause.onclick=()=>{userPaused=!userPaused;update()};
 hero.addEventListener("pointerenter",e=>{if(e.pointerType==="mouse"){hovered=true;schedule()}});
 hero.addEventListener("pointerleave",()=>{hovered=false;schedule()});
 hero.addEventListener("keydown",e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();manual(index+(e.key==="ArrowRight"?1:-1))}});
 hero.addEventListener("focusin",e=>{focused=e.target.matches(":focus-visible");schedule()});hero.addEventListener("focusout",e=>{if(!hero.contains(e.relatedTarget)){focused=false;schedule()}});
 document.addEventListener("visibilitychange",schedule);document.addEventListener("nova-motion-change",update);window.addEventListener("pagehide",()=>clearTimeout(timer));window.addEventListener("pageshow",schedule);
 activate(0);update();
}

function trailerHref(item){return "detail.html?id="+encodeURIComponent(item.id)+"#trailer"}
function trailerCards(items,limit=10){
 const seen=new Set(),titles=items.filter(m=>m?.trailer&&!seen.has(m.id)&&seen.add(m.id)).slice(0,limit);
 return titles.map(m=>`<article class="trailer-card"><a class="trailer-thumb" href="${trailerHref(m)}" aria-label="Open trailer for ${escapeHTML(m.title)}"><img loading="lazy" decoding="async" src="https://img.youtube.com/vi/${encodeURIComponent(m.trailer)}/hqdefault.jpg" alt="" onerror="this.onerror=null;this.src='assets/hero-night.webp'"><span class="trailer-play" aria-hidden="true"><span></span></span></a><a class="trailer-card-title" href="${trailerHref(m)}">${escapeHTML(m.title)}</a><div class="trailer-card-meta">${escapeHTML(m.year||"Anime")} · ${escapeHTML(m.format||"Series")}</div></article>`).join("");
}
function compactTitle(m,index=null){
 remember(m);
 return `<a class="compact-title" href="detail.html?id=${encodeURIComponent(m.id)}">${index===null?"":`<span class="pop-rank">${String(index+1).padStart(2,"0")}</span>`}<img src="${escapeHTML(safeArtwork(m.poster))}" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='assets/hero-night.webp'"><span class="compact-copy"><strong>${escapeHTML(m.title)}</strong><small>${escapeHTML([m.year,m.format,m.score!=null?"★ "+m.score:null].filter(Boolean).join(" · "))}</small></span><span class="compact-arrow" aria-hidden="true">→</span></a>`;
}
function tuning(title="Tuning in…",message="Connecting to the catalogue…"){return `<div class="tune-content" role="status"><span class="tune-mark" aria-hidden="true"><i></i><img src="assets/icon.svg" alt=""></span><h2>${escapeHTML(title)}</h2><p>${escapeHTML(message)}</p></div>`}
function renderRailControls(rail){
 const head=rail.closest(".channel-row")?.querySelector(".channel-head");if(!head)return;
 let tools=head.querySelector(".rail-tools"),progress=rail.nextElementSibling;
 if(tools){rail.dispatchEvent(new Event("scroll"));return}
 tools=document.createElement("div");tools.className="rail-tools";tools.innerHTML='<button class="rail-arrow" type="button" data-rail-dir="-1" aria-label="Scroll anime row left">‹</button><button class="rail-arrow" type="button" data-rail-dir="1" aria-label="Scroll anime row right">›</button>';
 const link=head.querySelector(".site-link");if(link)link.before(tools);else head.append(tools);
 progress=document.createElement("div");progress.className="rail-progress";progress.setAttribute("aria-hidden","true");progress.innerHTML="<span></span>";rail.after(progress);
 const update=()=>{const max=Math.max(0,rail.scrollWidth-rail.clientWidth);progress.firstElementChild.style.width=(max>0?Math.max(4,rail.scrollLeft/max*100):100)+"%";tools.querySelector('[data-rail-dir="-1"]').disabled=rail.scrollLeft<4;tools.querySelector('[data-rail-dir="1"]').disabled=rail.scrollLeft>=max-4};
 tools.addEventListener("click",e=>{const b=e.target.closest("[data-rail-dir]");if(b)rail.scrollBy({left:Number(b.dataset.railDir)*Math.max(rail.clientWidth*.78,340),behavior:window.YoruMotion?.level()==="off"?"instant":"smooth"})});rail.addEventListener("scroll",update,{passive:true});window.addEventListener("resize",update);requestAnimationFrame(update);
}
async function loadHome(){
 const specs=[
  ["homeTrending",{perPage:24,sort:["TRENDING_DESC"]}],
  ["homeAiring",{perPage:10,sort:["POPULARITY_DESC"],status:"RELEASING"}],
  ["homeTop",{perPage:10,sort:["SCORE_DESC"]}],
  ["homeMovies",{perPage:10,sort:["SCORE_DESC"],format:"MOVIE"}],
  ["homePopular",{perPage:12,sort:["POPULARITY_DESC"]}]
 ];
 const sections=new Map(),done=new Set(),gallery=$("#homeTrailers");let featuredRendered=false,oldTrailerSignature=null,heroBusy=false;
 function galleryUpdate(){const items=[...["homeTrending","homeAiring","homeTop","homeMovies","homePopular"].flatMap(k=>sections.get(k)||[])];const signature=[...new Map(items.filter(m=>m.trailer).map(m=>[m.id,m.trailer])).entries()].slice(0,10).map(([id,trailer])=>id+":"+trailer).join(",");if(!gallery||!signature&&done.size<specs.length||signature===oldTrailerSignature)return;oldTrailerSignature=signature;gallery.innerHTML=trailerCards(items)||'<div class="status-line">No official trailers are listed for these titles.</div>'}
 function render(id,items){
  const el=$("#"+id);if(!el)return;sections.set(id,items);
  
  el.innerHTML=id==="homePopular"?items.map((m,i)=>compactTitle(m,i)).join("")||'<div class="status-line">No popular titles found.</div>':cards(items);
  if(id!=="homePopular")renderRailControls(el);galleryUpdate();
 }
 async function shelf(id,vars,refresh=false){
  const el=$("#"+id);if(!el)return;
  const cached=refresh?null:cachedList(vars);
  if(cached?.media.length)render(id,cached.media);
  try{const res=await fetchList(vars,{refresh});if(!cached||JSON.stringify(cached.media)!==JSON.stringify(res.media))render(id,res.media);}
  catch(e){if(!sections.get(id)?.length){el.innerHTML='<div class="status-line error">Catalogue unavailable. <button type="button" class="retry-inline">Retry</button></div>';el.querySelector("button").onclick=()=>shelf(id,vars,true);}}
  finally{done.add(id);galleryUpdate()}
 }
 async function featured(refresh=false){
  if(heroBusy||featuredRendered)return;heroBusy=true;
  const range=featureWindow(),vars={perPage:24,status:"RELEASING",sort:["START_DATE_DESC","POPULARITY_DESC"],...range};
  const trendingVars=specs[0][1];
  try{
   let picks=[];
   try{picks=recentFeatures((await fetchList(vars,{refresh})).media,range)}catch{}
   let label="Latest airing anime";
   if(!picks.length){
    const available=sections.get("homeTrending")||cachedList(trendingVars)?.media;
    const current=!refresh&&available?.length?available:(await fetchList(trendingVars,{refresh})).media;
    picks=current.filter(m=>m.status==="Airing"&&(m.poster||m.heroBanner));
    if(!picks.length)picks=current.filter(m=>m.poster||m.heroBanner);
    label="Featured anime";
   }
   if(!picks.length)throw Error("No featured titles returned.");
   featuredRendered=true;renderFeatured(picks,label);
  }catch{
   $("#heroLoadStatus").textContent="Featured titles unavailable. Check your connection and retry.";
   $("#homeRetry").hidden=false;$("#heroSkel").classList.add("tune-error");
  }finally{heroBusy=false}
 }
 $("#homeRetry").onclick=()=>{$("#homeRetry").hidden=true;$("#heroSkel").classList.remove("tune-error");$("#heroLoadStatus").textContent="Connecting to the catalogue…";featured(true)};
 await Promise.all([featured(),...specs.map(([id,vars])=>shelf(id,vars))]);
}
function renderSearchExtras(items,query,first){
 const panel=$("#searchRelated"),trailers=$("#searchTrailers"),gallery=$("#searchTrailerGrid");
 if(!panel||!trailers)return;
 gallery.innerHTML=trailerCards(items,10)||'<div class="status-line">No official trailers listed for these search results.</div>';
 if(!first)return;trailers.hidden=false;panel.hidden=false;
 $("#browseWorkspace").classList.add("has-related");
 const anchor=items[0],host=$("#searchRelatedList");
 if(!anchor){host.innerHTML='<p class="status-line">No matching anime to suggest related titles for.</p>';return}
 $("#relatedAnchor").textContent="Related to "+anchor.title;
 host.innerHTML='<div class="status-line" role="status">Finding connected titles…</div>';
 const show=async()=>{
  const results=await Promise.allSettled([fetchDetail(anchor.id),fetchRecs(anchor.id)]);
  const detail=results[0].value,rec=results[1].value||[];
  const seen=new Set([anchor.id]);const related=[...(detail?.relations||[]).map(r=>r.node),...rec].filter(m=>m&&!seen.has(m.id)&&seen.add(m.id)).slice(0,8);
  host.innerHTML=related.length?related.map(m=>compactTitle(m)).join(""):`<div class="status-line">${results.some(r=>r.status==="rejected")?"Related titles temporarily unavailable.":"No connected recommendations listed."}</div>`;
  if(results.some(r=>r.status==="rejected")&&!related.length){const b=document.createElement("button");b.className="btn btn-ghost small";b.textContent="Retry";b.onclick=show;host.append(b)}
 };show();
}
async function loadBrowse(){
 const grid=$("#browseGrid");if(!grid)return;
 const filters={q:params.get("q")||"",sort:params.get("sort")||(params.get("q")?"SEARCH_MATCH":"TRENDING_DESC"),format:params.get("format")||"",genre:params.get("genre")||"",status:params.get("status")||""};
 if(filters.q){$("#browseHeading").textContent="Results for “"+filters.q+"”";$("#searchTrailers").hidden=false}
 const fields={q:"#browseSearch",sort:"#browseSort",format:"#browseFormat",genre:"#browseGenre",status:"#browseStatus"};
 Object.keys(fields).forEach(k=>{$(fields[k]).value=filters[k]});
 $("#browseForm").addEventListener("submit",e=>{e.preventDefault();const p=new URLSearchParams();Object.keys(fields).forEach(k=>{if($(fields[k]).value.trim())p.set(k,$(fields[k]).value.trim())});location.href="browse.html?"+p.toString()});
 let density=storeGet("yv_prism_grid","comfortable");function setDensity(v){grid.classList.toggle("prism-compact",v==="compact");$$("[data-grid-view]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.gridView===v)));try{storeSet("yv_prism_grid",v)}catch{}};setDensity(density);$$("[data-grid-view]").forEach(b=>b.onclick=()=>setDensity(b.dataset.gridView));
 const vars={perPage:24,sort:[filters.sort],...(filters.q?{search:filters.q}:{}),...(filters.format?{format:filters.format}:{}),...(filters.genre?{genre_in:[filters.genre]}:{}),...(filters.status?{status:filters.status}:{})};let current=0,busy=false,seen=new Set(),searchItems=[],more=$("#browseMore"),info=$("#browseMoreStatus");
 async function load(){if(busy)return;busy=true;more.disabled=true;info.textContent="Loading titles…";if(current===0){grid.innerHTML=skeletons(12);if(filters.q)$("#searchTrailerGrid").innerHTML='<div class="status-line" role="status">Loading trailers…</div>'}try{const res=await fetchList({...vars,page:current+1});const items=res.media.filter(m=>m&&!seen.has(m.id));items.forEach(m=>seen.add(m.id));if(current===0)grid.innerHTML=cards(items);else grid.insertAdjacentHTML("beforeend",items.map(cardHTML).join(""));if(filters.q){searchItems.push(...items);renderSearchExtras(searchItems,filters.q,current===0)}current++;$("#browseCount").textContent=seen.size.toLocaleString()+" of "+(res.pageInfo.total??seen.size).toLocaleString()+" titles";more.hidden=!res.pageInfo.hasNextPage||!items.length;info.textContent="";more.textContent="Load more titles"}catch(e){if(current===0){showStatus(grid,"Could not load titles. Please try again.",true);if(filters.q)showStatus($("#searchTrailerGrid"),"Trailers are temporarily unavailable. Please try again.",true)}info.textContent="Could not load titles.";more.hidden=false;more.textContent="Retry"}finally{busy=false;more.disabled=false}}
 more.onclick=load;load();
}
function seasonNow(){const m=new Date().getMonth()+1;return {season:m<=3?"WINTER":m<=6?"SPRING":m<=9?"SUMMER":"FALL",year:new Date().getFullYear()}}
async function loadSchedule(){
 const grid=$("#scheduleGrid");if(!grid)return;grid.innerHTML=skeletons(8);
 const now=seasonNow();
 try{const [season,upcoming]=await Promise.all([fetchList({perPage:18,season:now.season,seasonYear:now.year,sort:["POPULARITY_DESC"]}),fetchList({perPage:12,sort:["POPULARITY_DESC"],status:"NOT_YET_RELEASED"})]);grid.innerHTML=`<div class="schedule-section"><h2>${now.season} ${now.year} · In season</h2><div class="results-grid">${cards(season.media)}</div></div><div class="schedule-section"><h2>Coming soon</h2><div class="results-grid">${cards(upcoming.media)}</div></div>`}catch(e){showStatus(grid,"Release schedule is temporarily unavailable.",true)}
}
async function loadDetail(){
 const mount=$("#detailMount");if(!mount)return;const id=params.get("id");if(!id){showStatus(mount,"Choose an anime from Discover to open its dedicated detail page.");return}
 mount.innerHTML=tuning("Tuning in…","Loading anime details");
 try{const item=remember(await fetchDetail(id)),art=titleArtwork(item,selectedArt(item.id));document.title=`${item.title} — YoruVerse`;const facts=[["Format",item.format],["Episodes",item.episodes||"TBA"],["Status",item.status],["Year",item.year||"—"],["Score",item.score?item.score+"/10":"—"]];
 mount.innerHTML=`<div class="detail-hero"><div class="detail-hero-art" data-art-quality="loading" aria-hidden="true"><img alt="" decoding="async"></div><div class="detail-content"><img class="detail-poster" alt="${escapeHTML(item.title)} poster" decoding="async"><div class="detail-copy"><span class="page-kicker">Anime dossier / ${escapeHTML(item.year||"catalogue")}</span><h1>${escapeHTML(item.title)}</h1><div class="genre-chips">${item.genres.slice(0,5).map(g=>`<span class="genre-chip">${escapeHTML(g)}</span>`).join("")}</div><p>${escapeHTML(item.synopsis||"Synopsis unavailable.")}</p><div class="detail-actions"><a class="btn btn-primary" href="watch.html?animeId=${item.id}&title=${encodeURIComponent(item.title)}${item.trailer?`&trailer=${encodeURIComponent(item.trailer)}`:""}">Watch anime</a>${item.trailer?`<a class="btn btn-ghost" href="#trailer">Watch official trailer ↓</a>`:""}${saveButton(item,true)}</div></div></div></div>
 <div class="detail-layout"><div><section class="detail-block"><h2>Story</h2><p style="color:var(--muted);line-height:1.8">${escapeHTML(item.synopsis||"No synopsis available.")}</p></section><section class="detail-block detail-trailer" id="trailer" tabindex="-1"><h2>Official trailer</h2>${item.trailer?`<div class="detail-trailer-player" id="detailTrailerPlayer"><button type="button" class="detail-trailer-poster" id="loadDetailTrailer" aria-label="Play official trailer for ${escapeHTML(item.title)}"><img src="https://img.youtube.com/vi/${encodeURIComponent(item.trailer)}/hqdefault.jpg" alt="" loading="lazy" onerror="this.onerror=null;this.src='assets/hero-night.webp'"><span class="trailer-play"><span></span></span></button></div><a class="site-link trailer-external" href="https://www.youtube.com/watch?v=${encodeURIComponent(item.trailer)}" target="_blank" rel="noopener">Open official trailer on YouTube ↗</a>`:'<p class="status-line">No official trailer is listed for this title.</p>'}</section><section class="detail-block" id="relatedSeasons"><h2>Related seasons &amp; anime</h2><div class="relation-grid">${item.relations.length?item.relations.map(r=>`<div class="relation-item"><span class="relation-type">${escapeHTML(r.type.toLowerCase().replaceAll("_"," "))}</span>${cardHTML(r.node)}</div>`).join(""):'<div class="status-line">No related seasons have been listed yet.</div>'}</div></section><section class="detail-block"><h2>Recommended next</h2><div class="results-grid" id="detailRecs">${skeletons(4)}</div></section></div><aside class="detail-block"><h2>Title information</h2><div class="fact-list">${facts.map(([a,b])=>`<div class="fact"><span>${escapeHTML(a)}</span><strong>${escapeHTML(b)}</strong></div>`).join("")}</div></aside></div>`;
 const poster=$("#detailMount .detail-poster"),heroArt=$("#detailMount .detail-hero-art"),scene=$(".detail-scene");
 loadTitlePoster(poster,art.poster.length?art.poster:art.backdrop);
 const refreshArt=loadTitleArt(heroArt,art.backdrop,{high:true,onReady:(src,quality)=>{
  if(!scene)return;const img=scene.querySelector("img");
  img.onload=()=>{sizeTitleArt(img,scene);img.classList.add("art-ready")};
  img.src=src;
 }});
 // The hero and fixed scene share the same selected image and aspect mode.
 if(refreshArt&&typeof ResizeObserver!=="undefined"){const observer=new ResizeObserver(()=>{refreshArt();const img=scene?.querySelector("img");if(img?.complete&&img.naturalWidth)sizeTitleArt(img,scene)});observer.observe(heroArt);if(scene)observer.observe(scene);window.addEventListener("pagehide",()=>observer.disconnect(),{once:true})}
 syncSaved();
 const trailerButton=$("#loadDetailTrailer");if(trailerButton)trailerButton.onclick=()=>{
  const host=$("#detailTrailerPlayer");host.innerHTML=`<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(item.trailer)}?autoplay=1&rel=0&playsinline=1" title="${escapeHTML(item.title)} official trailer" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
 };
 if(location.hash==="#trailer")requestAnimationFrame(()=>{const el=$("#trailer");el?.scrollIntoView({behavior:"instant",block:"start"});el?.focus({preventScroll:true})});
 fetchRecs(item.id).then(recs=>{const el=$("#detailRecs");if(el){el.innerHTML=cards(recs.slice(0,8))}}).catch(()=>showStatus($("#detailRecs"),"Recommendations are temporarily unavailable."));
 }catch(e){showStatus(mount,"Could not load this anime. Please try again.",true);const b=document.createElement("button");b.className="btn btn-ghost";b.textContent="Retry details";b.onclick=loadDetail;mount.append(b)}
}
async function loadListPage(){
 const wrap=$("#myListContent");if(!wrap)return;const list=storeGet("yv_list",[]);const input=$("#collectionSearch"),sort=$("#collectionSort"),count=$("#collectionCount");if(input)input.oninput=loadListPage;if(sort)sort.onchange=loadListPage;
 if(count)count.textContent=list.length+" saved";const q=(input?.value||"").trim().toLowerCase();let shown=list.filter(x=>x.title.toLowerCase().includes(q));if(sort?.value==="title")shown=shown.slice().sort((a,b)=>a.title.localeCompare(b.title));if(sort?.value==="score")shown=shown.slice().sort((a,b)=>(b.score||0)-(a.score||0));
 if(!shown.length){wrap.innerHTML=list.length?'<div class="status-line">No saved anime match your search.</div>':'<div class="empty-state"><div class="es-icon">✦</div><h2>Your list is waiting</h2><p>Save titles from any poster or detail page.</p><a class="btn btn-primary" href="browse.html">Discover anime</a></div>';return}
 wrap.innerHTML=shown.map(x=>{remember(x);return `<div class="list-row-item"><img src="${escapeHTML(safeArtwork(x.poster))}" alt=""><div class="lri-info"><h4><a href="detail.html?id=${encodeURIComponent(x.id)}">${escapeHTML(x.title)}</a></h4><p>${escapeHTML(x.year||"Anime")} · ${x.score?`★ ${x.score}`:"Saved to your list"}</p></div><a class="btn btn-ghost small" href="${escapeHTML(watchHref(x))}">Watch</a><button class="collection-remove" type="button" data-save-id="${escapeHTML(x.id)}" data-save-wide="false" aria-label="Remove ${escapeHTML(x.title)}">Remove</button></div>`}).join("");
}
function loadHistory(){const el=$("#historyContent");if(!el)return;const history=storeGet("yv_history",[]);el.innerHTML=history.length?history.map(x=>`<div class="list-row-item"><img src="${escapeHTML(x.poster)}" alt=""><div class="lri-info"><h4><a href="detail.html?id=${x.id}">${escapeHTML(x.title)}</a></h4><p>${escapeHTML(x.episode||"Opened player")} · ${escapeHTML(x.date||"Recently")}</p></div><a class="btn btn-ghost small" href="watch.html?animeId=${x.id}&title=${encodeURIComponent(x.title)}">Resume</a></div>`).join(""):'<div class="empty-state"><div class="es-icon">◷</div><h2>No watch history yet</h2><p>Your recently opened player titles will be listed here on this device.</p><a class="btn btn-primary" href="browse.html">Find anime</a></div>'}
function saveHistory(item,episode){if(!item)return;const arr=storeGet("yv_history",[]).filter(x=>String(x.id)!==String(item.id));arr.unshift({id:item.id,title:item.title,poster:item.poster,episode:episode||"Opened player",date:new Date().toLocaleDateString()});storeSet("yv_history",arr.slice(0,50))}
async function anivexa(path,refresh=false){
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
 try{const res=await fetch(ANIVEXA_BASE+path,{signal:controller.signal,...(refresh?{cache:'no-store',headers:{'Cache-Control':'no-cache'}}:{})});if(!res.ok){let message='Anivexa API returned '+res.status;try{const j=await res.json();message=j.error||j.message||message}catch{}throw new Error(message)}return await res.json()}
 catch(e){if(e.name==='AbortError')throw new Error('Anivexa API timed out. Some providers respond slowly.');throw e}
 finally{clearTimeout(timer)}
}
async function sdkDub(path,body){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);
 try{
  const res=await fetch('/api/dub/'+path,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
  const data=await res.json();
  if(!res.ok)throw new Error(data.error||'anime-sdk returned HTTP '+res.status);
  return data;
 }catch(e){if(e.name==='AbortError')throw new Error('anime-sdk took too long to respond. Try again later.');throw e}
 finally{clearTimeout(timer)}
}
function normalizeEpisodeRows(data, animeId){
 const rows=[]; const providers=data?.providers||data?.results||data;
 if(!providers||typeof providers!=='object')return rows;
 const langName=x=>{const v=String(x||'').toLowerCase();return /dub|english|dual.?audio/.test(v)?'dub':/sub|japanese|raw/.test(v)?'sub':null};
 const add=(provider,containerLang,ep)=>{
  if(!ep||typeof ep!=='object')return;
  const id=ep.id??ep.episodeId??ep.slug??ep.number;if(id==null)return;
  const idText=String(id);
  // Some provider responses omit audio metadata on each item but encode it in the watch ID.
  const idLang=(idText.match(/\/(sub|dub)\//i)||[])[1] || (/\b(?:dub|english)\b/i.test(idText)?'dub':(/\b(?:sub|japanese)\b/i.test(idText)?'sub':null));
  const explicit=[containerLang,ep.audio,ep.language,ep.lang,ep.audioType,ep.type,ep.audioLanguage,ep.dub,ep.isDub,idLang];
  const evidence=explicit.map(v=>typeof v==='boolean'?(v?'dub':'sub'):langName(v)).filter(Boolean);
  // Prefer the episode's own language over a broad provider container label.
  const lang=langName(ep.audioLanguage)||langName(ep.audio)||langName(ep.language)||langName(ep.lang)||langName(ep.audioType)||langName(ep.type)||langName(idLang)||langName(containerLang)||'sub';
  const conflict=evidence.length>1 && evidence.some(v=>v!==lang);
  const number=ep.number??ep.episode??ep.ep??((idText.match(/(?:-|\/)(\d+)(?:\D*)$/)||[])[1]||null);
  const title=ep.title||ep.name||(number!=null?`Episode ${number}`:'Episode');
  rows.push({provider:String(ep.provider||provider).toLowerCase(),lang,languageConflict:conflict,id:idText,number:number??rows.length+1,title,image:ep.image||ep.thumbnail||'',filler:!!(ep.filler||ep.isFiller),raw:ep});
 };
 for(const [provider,value] of Object.entries(providers)){
  if(!value||typeof value!=='object'||Array.isArray(value)||value.error)continue;
  const eps=value.episodes??value;
  if(Array.isArray(eps)){for(const ep of eps)add(provider,ep.audio||ep.language||ep.lang||ep.audioType,ep);continue}
  if(eps&&typeof eps==='object'){
   let found=false;
   for(const [lang,list] of Object.entries(eps)){if(Array.isArray(list)){found=true;for(const ep of list)add(provider,lang,ep)}}
   if(!found&&Array.isArray(value.results))for(const ep of value.results)add(provider,ep.audio||ep.language||ep.lang||ep.audioType,ep);
  }
 }
 if(!rows.length&&Array.isArray(data?.episodes))for(const ep of data.episodes)add(ep.provider||'anivexa',ep.audio||ep.language||ep.lang||ep.audioType,ep);
 const grouped=new Map();
 for(const ep of rows){
  const n=String(ep.number).trim().toLowerCase();
  const t=String(ep.title||'').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ');
  const key=`${ep.lang}|${n||t}`;const existing=grouped.get(key);
  if(existing){if(!existing.sources.some(x=>x.provider===ep.provider&&x.id===ep.id))existing.sources.push(ep);if((existing.title.startsWith('Episode ')||existing.title==='Episode')&&ep.title)existing.title=ep.title;existing.filler=existing.filler||ep.filler}
  else grouped.set(key,{...ep,sources:[ep]});
 }
 return [...grouped.values()].sort((a,b)=>a.lang.localeCompare(b.lang)||(Number(a.number)||0)-(Number(b.number)||0));
}
function episodeWatchPath(ep,animeId,lang){
 const raw=String(ep.id||'').trim();
 // API episode IDs are often already complete watch paths. Enforce the selected language
 // segment so a DUB row can never accidentally request its SUB endpoint.
 if(raw.startsWith('/watch/')||raw.startsWith('watch/')){
  const path=raw.startsWith('/')?raw:`/${raw}`;
  const parts=path.split('/');
  if(parts.length>=6&&parts[1]==='watch'){
   const encodedLanguage=String(parts[4]||'').toLowerCase();
   if((encodedLanguage==='sub'||encodedLanguage==='dub')&&encodedLanguage!==lang)
    throw new Error(`Provider episode ID is ${encodedLanguage.toUpperCase()}, not ${lang.toUpperCase()}; refusing to request the wrong audio version.`);
   return path;
  }
  return path;
 }
 const provider=String(ep.provider||'anihq').toLowerCase();
 const slug=raw.startsWith(provider+'-')?raw:`${provider}-${raw}`;
 return `/watch/${encodeURIComponent(provider)}/${encodeURIComponent(animeId)}/${lang}/${encodeURIComponent(slug)}`;
}
async function loadWatch(){
 const player=$('#playerStage'),list=$('#episodeList');if(!player||!list)return;
 let animeId=params.get('animeId'),title=params.get('title')||'';
 if(!animeId&&!title){player.innerHTML='<div class="player-empty"><div class="player-orbit">▶</div><h2>Finding your first anime…</h2><p>Loading a featured title.</p></div>';try{const featured=await fetchList({page:1,perPage:1,sort:['TRENDING_DESC']});if(featured.media?.[0]){animeId=String(featured.media[0].id);title=featured.media[0].title;params.set('animeId',animeId);params.set('title',title);history.replaceState({},'',`${location.pathname}?${params.toString()}`)}else throw new Error('No featured title returned')}catch(e){showStatus(player,'Could not load a featured title. Check your internet connection and refresh.',true);return}}
 
 const metaPromise=(animeId&&/^\d+$/.test(animeId)?fetchDetail(animeId):Promise.resolve(null)).catch(()=>null);
 metaPromise.then(meta=>{if(meta&&$('#watchTitle'))$('#watchTitle').textContent=meta.title});
 const episodeCacheKey='yv_episode_lists_v4';
 try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k?.startsWith('yv_episodes_v3_'))localStorage.removeItem(k)}}catch{}
 const allEpisodeLists=storeGet(episodeCacheKey,{})||{};
 const savedEpisodes=allEpisodeLists[animeId];
 const cachedEpisodes=savedEpisodes&&Date.now()-savedEpisodes.time<10*60*1000&&Array.isArray(savedEpisodes.rows)&&savedEpisodes.rows.length?savedEpisodes.rows:null;
 const episodePromise=animeId&&/^\d+$/.test(animeId)
   ?(cachedEpisodes?Promise.resolve(cachedEpisodes):anivexa(`/episodes/anihq/animenosub/reanime/${encodeURIComponent(animeId)}`).then(data=>{
    const rows=normalizeEpisodeRows(data,animeId).filter(x=>x.lang==='sub');
    if(rows.length){
     // No raw response, playback URLs, or subtitle URLs are cached.
     const clean=({provider,lang,languageConflict,id,number,title,filler})=>({provider,lang,languageConflict,id,number,title,filler});
     const compact=rows.map(row=>({...clean(row),sources:row.sources.map(clean)}));
     const entries=Object.entries({...allEpisodeLists,[animeId]:{time:Date.now(),rows:compact}}).filter(([,v])=>Date.now()-v.time<10*60*1000).sort((a,b)=>b[1].time-a[1].time).slice(0,12);
     let size=0;try{storeSet(episodeCacheKey,Object.fromEntries(entries.filter(([,v])=>{const n=JSON.stringify(v).length;if(size+n>450000)return false;size+=n;return true})))}catch{}
    }
    return rows;
   }))
   :Promise.reject(new Error('Open this anime from the YoruVerse catalogue.'));
 player.innerHTML=tuning("Tuning in…","Finding available episodes");list.innerHTML='<div class="status-line" role="status">Finding available episodes…</div>';
 const [meta,episodeResult]=await Promise.all([metaPromise,episodePromise.then(data=>({data})).catch(error=>({error}))]);
 const initialEpisodeData=episodeResult.data;
 const displayTitle=meta?.title||title||'Selected anime';if($('#watchTitle'))$('#watchTitle').textContent=displayTitle;
 if(meta?.id){const link=$("#watchDetailsLink");if(link){link.href="detail.html?id="+encodeURIComponent(meta.id);link.hidden=false}}

 list.innerHTML='<div class="status-line">Finding available episodes…</div>';
 try{
  if(!animeId||!/^\d+$/.test(animeId))throw new Error('Open this anime from the YoruVerse catalogue.');
  // SUB keeps the existing Anivexa episode data and sources. DUB is fetched
  // only on selection, so anime-sdk availability cannot delay SUB playback.
  const subEpisodes=Array.isArray(initialEpisodeData)?initialEpisodeData:[];
  let lang=subEpisodes.length?'sub':'dub',dubEpisodes=[],dubReady=false,dubPromise=null,selection=0,preferredNumber=null;
  list.innerHTML=`<div class="yv-episode-controls"><div class="yv-lang-tabs" role="group" aria-label="Audio language"><button type="button" data-lang="sub" class="yv-lang-btn">SUB</button><button type="button" data-lang="dub" class="yv-lang-btn">DUB</button></div></div><div class="yv-episode-items" id="yvEpisodeItems"></div>`;
  const mount=$('#yvEpisodeItems');
  function stopPrevious(){
   window.__yvPlaybackRequestId=(window.__yvPlaybackRequestId||0)+1;
   if(window.__yvPlaybackCleanup){try{window.__yvPlaybackCleanup()}catch{}window.__yvPlaybackCleanup=null}
   $('#yvPlaybackExtras')?.remove();window.__yvEpisodeNav=null;
  }
  function empty(message){
   player.innerHTML=`<div class="player-empty"><div class="player-orbit">!</div><h2>${lang.toUpperCase()} episodes</h2><p>${escapeHTML(message)}</p></div>`;
   if($('#currentEpisode'))$('#currentEpisode').textContent=lang.toUpperCase()+' unavailable';
  }
  function renderEpisodes(available){
   available=available.slice().sort((a,b)=>Number(a.number)-Number(b.number));
   const selectedIndex=Math.max(0,available.findIndex(ep=>String(ep.number)===String(preferredNumber)));
   mount.innerHTML=available.map((ep,i)=>`<button class="episode ${i===selectedIndex?'active':''}" data-ep-index="${i}"><span class="ep-num">${escapeHTML(ep.number||i+1)}</span><span>${escapeHTML(ep.title||'Episode '+(i+1))}<small>${lang==='dub'?'DUB':(ep.filler?'SUB · Filler':'SUB')}</small></span></button>`).join('');
   const filter=$('#episodeSearch');if(filter)$$('.episode',mount).forEach(b=>b.hidden=!b.innerText.toLowerCase().includes(filter.value.toLowerCase()));
   const capturedLang=lang;
   const play=item=>{
    if(capturedLang!==lang||!item)return;
    const idx=available.indexOf(item);preferredNumber=item.number;
    if(!window.__yvEpisodeNav)return;window.__yvEpisodeNav.index=idx;
    $$('.episode',mount).forEach(b=>b.classList.toggle('active',Number(b.dataset.epIndex)===idx));
    return playAnivexaEpisode(item,animeId,displayTitle,meta,capturedLang,item.sources||[item]);
   };
   window.__yvEpisodeNav={available,index:selectedIndex,play};
   mount.onclick=e=>{const b=e.target.closest('[data-ep-index]');if(b)play(available[Number(b.dataset.epIndex)])};
   if(available.length)return play(available[selectedIndex]);
  }
  async function selectLanguage(next,{reload=false}={}){
   const request=++selection;lang=next;stopPrevious();
   $$('[data-lang]',list).forEach(b=>{const active=b.dataset.lang===lang;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))});
   mount.onclick=null;
   if(next==='sub'){
    if(!subEpisodes.length){const message=episodeResult.error?'Could not load SUB episodes. Please try again.':'No SUB episodes are currently available.';showStatus(mount,message,true);empty(message);return}
    return renderEpisodes(subEpisodes);
   }
   showStatus(mount,'Finding English DUB episodes…');
   player.innerHTML=tuning("Finding English DUB…","Checking available episodes");
   if($('#currentEpisode'))$('#currentEpisode').textContent='Loading DUB…';
   try{
    if(!dubReady||reload){
     if(!dubPromise){
      dubReady=false;
      dubPromise=sdkDub('episodes',{animeId,title:displayTitle,aliases:[meta?.romaji,meta?.english].filter(Boolean),year:meta?.year,episodeCount:meta?.episodes}).then(data=>{
       dubEpisodes=(Array.isArray(data.episodes)?data.episodes:[]).map(ep=>({...ep,lang:'dub',provider:'anime-sdk',catalogId:data.catalogId}));
       dubReady=true;
      }).finally(()=>{dubPromise=null});
     }
     await dubPromise;
    }
    if(request!==selection||lang!=='dub')return;
    if(!dubEpisodes.length)throw new Error('anime-sdk has no English DUB episodes for this title.');
    return renderEpisodes(dubEpisodes);
   }catch(e){
    if(request!==selection||lang!=='dub')return;
    const message="English DUB episodes are unavailable right now. Please try again.";empty(message);showStatus(mount,message,true);
    const retry=document.createElement('button');retry.type='button';retry.className='btn btn-ghost';retry.textContent='Retry DUB list';retry.onclick=()=>selectLanguage('dub',{reload:true});mount.append(retry);
   }
  }
  window.__yvReloadDubList=()=>selectLanguage('dub',{reload:true});
  list.querySelectorAll('[data-lang]').forEach(b=>b.addEventListener('click',()=>{if(b.dataset.lang!==lang)selectLanguage(b.dataset.lang)}));
  await selectLanguage(lang);
 }catch(e){showStatus(list,'Episodes are temporarily unavailable. Please try again.',true);player.innerHTML=`<div class="player-empty"><div class="player-orbit">▶</div><h2>Episodes unavailable</h2><p>No playable episodes were found. Please try again.</p><a class="btn btn-primary" href="browse.html">Choose another anime</a></div>`}
}
function dubPlayers(data,lang,provider){
 const players=new Map();
 if(lang!=='dub'||provider!=='reanime'||data.audio!=='dub')return players;
 for(const item of [data.streams,data.embeds].filter(Array.isArray).flat()){
  if(!item|| (item.audio||item.type)!=='dub')continue;
  const label=item.server||item.name;
  if(!['HD-1','HD-2'].includes(label))continue;
  try{
   const url=new URL(item.embed||item.url);
   if(url.origin==='https://flixcloud.cc'&&!url.username&&!url.password&&url.pathname.startsWith('/e/')&&url.pathname.length>3)
    players.set(label,url.href);
  }catch{}
 }
 return players;
}
async function playAnivexaEpisode(ep,animeId,title,meta,lang,fallbacks=[],refresh=false){
 const player=$('#playerStage');if(!player)return;
 $('#yvPlaybackExtras')?.remove();
 const requestId=(window.__yvPlaybackRequestId||0)+1;window.__yvPlaybackRequestId=requestId;
 const isCurrent=()=>window.__yvPlaybackRequestId===requestId;
 if(window.__yvPlaybackCleanup){try{window.__yvPlaybackCleanup()}catch{}window.__yvPlaybackCleanup=null}else if(window.__yvActiveHls){try{window.__yvActiveHls.destroy()}catch{}window.__yvActiveHls=null}
 player.innerHTML=tuning("Preparing your episode…","Getting the episode ready");
 const queue=[...(fallbacks.length?fallbacks:[ep])];
 let selected=null,lastError='';
 for(let i=0;i<queue.length;i++){
  if(!isCurrent())return;
  const candidate=queue[i];
  try{
   if(candidate.languageConflict)throw new Error('Conflicting provider language metadata; source was not trusted.');
   const data=candidate.provider==='anime-sdk'&&lang==='dub'
    ?await sdkDub('watch',{catalogId:candidate.catalogId,episode:candidate.number})
    :await anivexa(episodeWatchPath(candidate,animeId,lang),refresh);
   const streams=data.streams||data.sources||data.videoSources||data.data?.streams||data.data?.sources||[];
   const responseLang=String(data.audioLanguage||data.audio||data.language||data.lang||data.data?.audioLanguage||data.data?.audio||data.data?.language||'').toLowerCase();
   if(lang==='dub'&&(candidate.provider==='anime-sdk'?responseLang!=='dub':/sub|japanese|original/.test(responseLang)))throw new Error('Provider did not confirm English DUB audio.');
   if(lang==='sub'&&/dub|english/.test(responseLang))throw new Error('Provider returned metadata identifying this stream as DUB, not SUB.');
   const entries=Array.isArray(streams)?streams.filter(x=>x&&typeof x==='object'&&(x.url||x.file||x.src)):[];
   const directEntries=entries.filter(x=>!/(embed|iframe|filemoon|streamtape)/i.test(String(x.type||x.kind||x.server||''))&&(/\.(m3u8|mp4|webm)(?:[?#]|$)/i.test(String(x.url||x.file||x.src||''))||/^(hls|mp4|webm|video)$/i.test(String(x.type||x.kind||''))));
   const hdEntries=directEntries.filter(x=>/\bhd\s*[-_ ]?[12]\b/i.test(String(x.label||x.name||x.title||x.quality||x.server||'')));
   const hdStreams=[];
   for(let n=1;n<=2;n++){
    const match=hdEntries.find(x=>new RegExp(`\\bhd\\s*[-_ ]?${n}\\b`,'i').test(String(x.label||x.name||x.title||x.quality||x.server||'')));
    if(match){const streamUrl=match.url||match.file||match.src;if(!hdStreams.some(s=>s.url===streamUrl))hdStreams.push({label:`HD-${n}`,url:streamUrl,type:match.type||match.kind||(/\.m3u8(?:[?#]|$)/i.test(streamUrl)?'hls':(/\.mp4(?:[?#]|$)/i.test(streamUrl)?'mp4':'webm')),raw:match})}
   }
   // If the API labels its two direct quality entries differently, retain the first two direct streams.
   if(directEntries.length>=2&&hdStreams.length<2){for(const x of directEntries){const streamUrl=x.url||x.file||x.src;if(hdStreams.some(s=>s.url===streamUrl))continue;const free=[1,2].find(n=>!hdStreams.some(s=>s.label===`HD-${n}`));if(!free)break;hdStreams.push({label:`HD-${free}`,url:streamUrl,type:x.type||x.kind||(/\.m3u8(?:[?#]|$)/i.test(streamUrl)?'hls':(/\.mp4(?:[?#]|$)/i.test(streamUrl)?'mp4':'webm')),raw:x})}hdStreams.sort((a,b)=>a.label.localeCompare(b.label))}
   const firstDirect=directEntries[0]||null;
   const url=hdStreams[0]?.url||firstDirect?.url||firstDirect?.file||firstDirect?.src||data.url||data.streamUrl||data.data?.url||data.data?.streamUrl;
   const embed=entries.find(x=>/(embed|iframe|filemoon|streamtape)/i.test(String(x.type||x.kind||x.server||'')))?.url||data.embed||data.embedUrl||data.embedURL||data.data?.embed||data.data?.embedUrl;
   if(!url&&!embed)throw new Error(data.error||data.message||'Provider returned no playable stream for this language');
   selected={candidate,data,hdStreams,url,embed,streamType:hdStreams[0]?.type||firstDirect?.type||firstDirect?.kind||url,providerIndex:i};break;
  }catch(error){lastError=`${candidate.provider||'Provider'}: ${error.message||'request failed'}`;console.warn('[YoruVerse] Playback attempt was unsuccessful.')}
 }
 if(!isCurrent())return;
 if(!selected){player.innerHTML=`<div class="player-empty"><div class="player-orbit">!</div><h2>${lang.toUpperCase()} episode unavailable</h2><p>This episode could not be played right now. Please retry or choose another episode.</p><button type="button" class="btn btn-primary" id="yvRetryEpisode">Retry episode</button></div>`;$('#yvRetryEpisode')?.addEventListener('click',()=>ep.provider==='anime-sdk'&&/expired/i.test(lastError)?window.__yvReloadDubList?.():playAnivexaEpisode(ep,animeId,title,meta,lang,queue));if($('#currentEpisode'))$('#currentEpisode').textContent='Episode unavailable';return}
 const {candidate,data,hdStreams,embed,providerIndex}=selected;
 if(!selected.url){player.innerHTML=`<iframe class="yv-embed-player" src="${escapeHTML(embed)}" title="${escapeHTML(title+' '+candidate.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;if($('#currentEpisode'))$('#currentEpisode').textContent=`${candidate.title||`Episode ${candidate.number}`} · ${lang.toUpperCase()}`;return}
 const isHdPair=hdStreams.length>=2;
 const sdkDubSource=candidate.provider==='anime-sdk'&&lang==='dub';
 const activeStreams=(isHdPair||sdkDubSource&&hdStreams.length)?hdStreams:[{label:sdkDubSource?'HD-1':'Video',url:selected.url,type:selected.streamType||selected.data.streamType||selected.data.type||selected.url,raw:hdStreams[0]?.raw}];
 if(sdkDubSource)for(const stream of activeStreams){if(stream.raw?.resolution)stream.label+=' · '+stream.raw.resolution+'p'}
 player.innerHTML=`<div class="yv-player-frame"><video id="yvVideo" playsinline preload="metadata" poster="${escapeHTML(meta?.banner||meta?.poster||'')}"></video><div class="yv-player-shade"><span>${escapeHTML(title)}</span><strong>${escapeHTML(candidate.title||`Episode ${candidate.number}`)}</strong></div><div class="yv-controls"><div class="yv-progress-wrap"><input id="yvSeek" class="yv-seek" type="range" min="0" max="1000" value="0" aria-label="Seek"></div><div class="yv-control-row"><button id="yvPlay" title="Play/Pause">▶</button><button id="yvBack" title="Back 10 seconds">−10</button><button id="yvForward" title="Forward 10 seconds">+10</button><button id="yvPrev" title="Previous episode">|◀</button><button id="yvNext" title="Next episode">▶|</button><span id="yvClock">0:00 / 0:00</span><span class="yv-control-spacer"></span><label class="yv-control-label">Quality <select id="yvQuality"><option value="auto">Auto</option></select></label><label class="yv-control-label">Speed <select id="yvSpeed"><option>0.5</option><option>0.75</option><option selected>1</option><option>1.25</option><option>1.5</option><option>1.75</option><option>2</option></select></label><label class="yv-control-label">Audio <select id="yvAudio"><option value="-1">Default</option></select></label><label class="yv-control-label">CC <select id="yvCaptions"><option value="-1">Off</option></select></label><button id="yvMute" title="Mute">🔊</button><input id="yvVolume" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume"><button id="yvPip" title="Picture in picture">▣</button><button id="yvTheatre" title="Theatre mode">▭</button><button id="yvFullscreen" title="Fullscreen">⛶</button></div></div></div>`;
 const extras=document.createElement('div');extras.id='yvPlaybackExtras';extras.className='yv-playback-extras';extras.innerHTML=`<div class="yv-hd-switcher" id="yvHdSwitcher" ${isHdPair||sdkDubSource?'':'hidden'}><span class="yv-hd-status" id="yvHdStatus" aria-live="polite">Preparing HD-1…</span><div class="yv-hd-buttons"><button type="button" data-hd-index="0">HD-1</button><button type="button" data-hd-index="1">HD-2</button></div></div><p class="yv-playback-message" id="yvPlaybackMessage" role="status" aria-live="polite" hidden></p>`;player.insertAdjacentElement('afterend',extras);
 if(sdkDubSource){
  $$('[data-hd-index]',extras).forEach((button,i)=>{if(activeStreams[i])button.textContent=activeStreams[i].label;else button.hidden=true});
  const row=document.createElement('div');row.className='yv-hd-buttons';row.style.flexWrap='wrap';
  const reload=document.createElement('button');reload.type='button';reload.textContent='Retry DUB playback';
  reload.onclick=()=>playAnivexaEpisode(ep,animeId,title,meta,lang,queue,true);
  row.append(reload);extras.append(row);
 }
 const video=$('#yvVideo'),$id=id=>document.getElementById(id);let hls=null,activeIndex=0,hasPlayed=false,sourceRetries=[0,0],switching=false,attemptToken=0,startupTimer=null,bufferTimer=null,controlsBound=false,sourceEvents=null;
 const setMessage=(msg,show=true)=>{const el=$id('yvPlaybackMessage');if(el){el.textContent=msg;el.hidden=!show}};
 const setActiveLabel=()=>{const label=activeStreams[activeIndex].label;const status=$id('yvHdStatus');if(status)status.textContent=hasPlayed?`Playing · ${label}`:`Loading · ${label}`;$$('[data-hd-index]',extras).forEach(b=>{b.classList.toggle('active',Number(b.dataset.hdIndex)===activeIndex);b.disabled=Number(b.dataset.hdIndex)>=activeStreams.length})};
 const players=dubPlayers(data,lang,candidate.provider);
 const frame=video.closest('.yv-player-frame');
 const ui=window.YoruPlayerUI?.install(frame,video);
 let embedded=null;
 function openProvider(label){
  if(!isCurrent()||!players.has(label))return;
  attemptToken++;
  destroySource();
  frame.style.display='none';
  embedded=document.createElement('iframe');
  embedded.className='yv-embed-player';
  embedded.title=title+' · DUB · '+label;
  embedded.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
  embedded.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');
  embedded.referrerPolicy='strict-origin-when-cross-origin';
  embedded.src=players.get(label);
  player.append(embedded);
  for(const b of $$('[data-hd-index]',extras))b.classList.remove('active');
  for(const b of $$('[data-provider]',extras))b.classList.toggle('active',b.dataset.provider===label);
  $id('yvHdStatus').textContent='Player · '+label;
  setMessage('Press Play. If playback fails, try another HD option.');
 }
 if(lang==='dub'&&candidate.provider==='reanime'){
  const row=document.createElement('div');row.className='yv-hd-buttons';row.style.flexWrap='wrap';
  for(const label of [...players.keys()].sort()){
   const button=document.createElement('button');button.type='button';button.dataset.provider=label;
   button.textContent='Player '+label;button.onclick=()=>openProvider(label);row.append(button);
  }
  const reload=document.createElement('button');reload.type='button';reload.textContent='Retry DUB playback';
  reload.onclick=()=>playAnivexaEpisode(ep,animeId,title,meta,lang,queue,true);
  row.append(reload);extras.append(row);
 }
 const destroySource=()=>{
  embedded?.remove();embedded=null;frame.style.display='';
  for(const b of $$('[data-provider]',extras))b.classList.remove('active');
  clearTimeout(startupTimer);clearTimeout(bufferTimer);if(sourceEvents){sourceEvents.abort();sourceEvents=null}if(hls){try{hls.destroy()}catch{}hls=null}if(window.__yvActiveHls)window.__yvActiveHls=null;video.pause();video.removeAttribute('src');video.load()};
 const failSource=(reason)=>{if(!isCurrent()||switching)return;sourceRetries[activeIndex]=Math.max(1,sourceRetries[activeIndex]);switching=true;destroySource();const failed=activeStreams[activeIndex].label;const next=isHdPair?1-activeIndex:-1;if(next>=0&&sourceRetries[next]===0){setMessage(`${failed} unavailable. Switching to ${activeStreams[next].label}…`);activeIndex=next;switching=false;startSource(false);setMessage(failed+" failed. Switching to "+activeStreams[next].label+"…");return}if(queue.length>providerIndex+1){setMessage(isHdPair?'Both HD options are unavailable. Trying another player…':`${failed} unavailable. Trying another player…`);const remaining=queue.slice(providerIndex+1);switching=false;playAnivexaEpisode(ep,animeId,title,meta,lang,remaining);return}
  switching=false;
  if(players.size){openProvider(players.has('HD-1')?'HD-1':players.keys().next().value);return}
  if(sdkDubSource)$id('yvHdStatus').textContent='Playback unavailable';
  ui?.show('error','Playback unavailable','Try another HD option or retry below.');
  setMessage(sdkDubSource?'This video is unavailable. Try another quality or retry playback.':isHdPair?'Both HD options are unavailable. Choose HD-1 or HD-2 to retry.':'This video is unavailable. Try the episode again.',true);const retry=$id('yvRetrySource');if(!retry){const b=document.createElement('button');b.id='yvRetrySource';b.type='button';b.className='btn btn-primary';b.textContent='Retry video';extras?.append(b);b.addEventListener('click',()=>{sourceRetries[activeIndex]=0;setMessage('Retrying '+activeStreams[activeIndex].label+'…');startSource(true)})}
 };
 const setupControls=()=>{const play=$id('yvPlay'),seek=$id('yvSeek'),clock=$id('yvClock'),quality=$id('yvQuality'),captions=$id('yvCaptions'),audio=$id('yvAudio');const fmt=t=>!Number.isFinite(t)?'0:00':`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;if(!controlsBound){controlsBound=true;play.onclick=()=>video.paused?video.play().catch(()=>ui?.ready()):video.pause();$id('yvBack').onclick=()=>{if(Number.isFinite(video.duration))video.currentTime=Math.max(0,video.currentTime-10)};$id('yvForward').onclick=()=>{if(Number.isFinite(video.duration))video.currentTime=Math.min(video.duration,video.currentTime+10)};$id('yvPrev').onclick=()=>{const nav=window.__yvEpisodeNav;if(nav&&nav.index>0){nav.index--;nav.play(nav.available[nav.index])}};$id('yvNext').onclick=()=>{const nav=window.__yvEpisodeNav;if(nav&&nav.index<nav.available.length-1){nav.index++;nav.play(nav.available[nav.index])}};video.addEventListener('timeupdate',()=>{if(Number.isFinite(video.duration)&&video.duration>0){seek.value=String(Math.round(video.currentTime/video.duration*1000));clock.textContent=`${fmt(video.currentTime)} / ${fmt(video.duration)}`}});seek.oninput=()=>{if(Number.isFinite(video.duration))video.currentTime=Number(seek.value)/1000*video.duration};$id('yvSpeed').onchange=e=>video.playbackRate=Number(e.target.value);$id('yvMute').onclick=()=>{video.muted=!video.muted;if(ui)ui.update();else $id('yvMute').textContent=video.muted?'🔇':'🔊'};$id('yvVolume').oninput=e=>{video.volume=Number(e.target.value);video.muted=video.volume===0};$id('yvFullscreen').onclick=()=>{const box=player.querySelector('.yv-player-frame');if(document.fullscreenElement)document.exitFullscreen?.()?.catch?.(()=>{});else box.requestFullscreen?.()?.catch?.(()=>{})};$id('yvTheatre').onclick=()=>{const on=player.classList.toggle('yv-theatre');player.closest('.watch-layout')?.classList.toggle('theatre-active',on);$id('yvTheatre').setAttribute('aria-pressed',String(on))};$id('yvPip').onclick=async()=>{try{if(document.pictureInPictureElement)await document.exitPictureInPicture();else if(document.pictureInPictureEnabled)await video.requestPictureInPicture()}catch{}};for(const [i,track] of [...video.textTracks].entries()){const opt=document.createElement('option');opt.value=String(i);opt.textContent=track.label||track.language||`Subtitle ${i+1}`;captions.append(opt)}captions.onchange=e=>[...video.textTracks].forEach((t,i)=>t.mode=String(i)===e.target.value?'showing':'disabled')}if(hls){quality.disabled=false;audio.disabled=false;quality.innerHTML='<option value="auto">Auto</option>'+hls.levels.map((l,i)=>`<option value="${i}">${l.height?l.height+'p':Math.round(l.bitrate/1000)+' kbps'}</option>`).join('');quality.onchange=e=>{if(hls)hls.currentLevel=e.target.value==='auto'?-1:Number(e.target.value)};if(hls.audioTracks?.length){audio.innerHTML=hls.audioTracks.map((t,i)=>`<option value="${i}">${escapeHTML(t.name||t.lang||'Track '+(i+1))}</option>`).join('');const desired=lang==='dub'?hls.audioTracks.findIndex(t=>/en|eng|english/i.test(`${t.lang||''} ${t.name||''}`)):-1;if(desired>=0){hls.audioTrack=desired;audio.value=String(desired)}audio.onchange=e=>{if(hls)hls.audioTrack=Number(e.target.value)}}else{audio.disabled=true;audio.innerHTML='<option>Default</option>'}}else{quality.innerHTML='<option>Auto</option>';quality.disabled=true;audio.disabled=true;audio.innerHTML='<option>Default</option>'}};
 const startSource=(manual=false)=>{if(!isCurrent())return;attemptToken++;destroySource();const thisAttempt=attemptToken;switching=false;hasPlayed=false;$id('yvRetrySource')?.remove();ui?.show('loading','Tuning in…','Loading '+activeStreams[activeIndex].label);setActiveLabel();setMessage(`Loading ${activeStreams[activeIndex].label}…`);if(manual)sourceRetries[activeIndex]=0;const stream=activeStreams[activeIndex],url=stream.url,type=String(stream.type||url).toLowerCase();sourceEvents=new AbortController();const eventOptions={signal:sourceEvents.signal};let failedOnce=false,settled=false;const markStarted=()=>{if(!isCurrent()||thisAttempt!==attemptToken)return;settled=true;hasPlayed=true;clearTimeout(startupTimer);ui?.show('playing','');setActiveLabel();setMessage('',false);if(meta)saveHistory(meta,candidate.title||'Episode')};video.addEventListener('playing',markStarted,{...eventOptions,once:true});video.addEventListener('error',()=>{if(isCurrent()&&thisAttempt===attemptToken)onFatal('media error')},{...eventOptions,once:true});startupTimer=setTimeout(()=>{if(!settled&&isCurrent()&&thisAttempt===attemptToken)onFatal('playback startup timed out')},22000);
  const onFatal=detail=>{if(failedOnce||!isCurrent()||thisAttempt!==attemptToken)return;failedOnce=true;clearTimeout(startupTimer);clearTimeout(bufferTimer);if(!sdkDubSource&&sourceRetries[activeIndex]<1){sourceRetries[activeIndex]++;ui?.show('loading','Retrying video…','Waiting for the video');setMessage(`${stream.label} could not start. Retrying…`);if(hls){try{hls.destroy()}catch{}hls=null;window.__yvActiveHls=null}setTimeout(()=>{if(isCurrent()&&thisAttempt===attemptToken)startSource(false)},500)}else failSource(detail||'fatal HLS error')};
  const clearBufferTimer=()=>{clearTimeout(bufferTimer);bufferTimer=null};
  video.addEventListener('playing',clearBufferTimer,eventOptions);
  video.addEventListener('pause',clearBufferTimer,eventOptions);
  video.addEventListener('ended',clearBufferTimer,eventOptions);
  video.addEventListener('waiting',()=>{if(hasPlayed&&!video.paused&&!bufferTimer)bufferTimer=setTimeout(()=>{bufferTimer=null;if(!video.paused&&isCurrent()&&thisAttempt===attemptToken)onFatal('buffering timed out')},25000)},eventOptions);
  const playWhenReady=()=>{
   if(!isCurrent()||thisAttempt!==attemptToken||failedOnce)return;
   setupControls();ui?.update();
   if(storeGet("yv_settings",{}).autoplay===false){clearTimeout(startupTimer);settled=true;ui?.ready();setMessage('Press Play to start playback.');return}
   video.play().catch(err=>{
    if(!isCurrent()||thisAttempt!==attemptToken||failedOnce)return;
    if(err.name==='NotAllowedError'||err.name==='AbortError'){clearTimeout(startupTimer);settled=true;ui?.ready();setMessage('Press Play to start playback.')}
    else onFatal('media playback error');
   });
  };
  if(type.includes('m3u8')||type.includes('mpegurl')||type==='hls'||/\.m3u8(?:[?#]|$)/i.test(url)){
   const attach=()=>{if(!isCurrent()||thisAttempt!==attemptToken)return;if(window.Hls&&window.Hls.isSupported()){hls=new window.Hls({enableWorker:true,capLevelToPlayerSize:true,backBufferLength:30,manifestLoadingTimeOut:12000,manifestLoadingMaxRetry:1,levelLoadingTimeOut:12000,levelLoadingMaxRetry:1,fragLoadingTimeOut:15000,fragLoadingMaxRetry:1});window.__yvActiveHls=hls;hls.on(window.Hls.Events.MANIFEST_PARSED,playWhenReady);hls.on(window.Hls.Events.ERROR,(_e,d)=>{if(d.fatal)onFatal(d.details||d.type||'HLS error')});hls.loadSource(url);hls.attachMedia(video)}else if(video.canPlayType('application/vnd.apple.mpegurl')){video.src=url;video.addEventListener('loadedmetadata',playWhenReady,{...eventOptions,once:true})}else onFatal('HLS playback is not supported in this browser')};
   if(window.Hls)attach();else{
    if(!window.__yvHlsLibrary)window.__yvHlsLibrary=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';script.onload=resolve;script.onerror=()=>{script.remove();reject(new Error('HLS library failed to load'))};document.head.append(script)}).catch(e=>{window.__yvHlsLibrary=null;throw e});
    window.__yvHlsLibrary.then(attach).catch(()=>onFatal('HLS player library failed to load'));
   }
  }else{
   video.addEventListener('loadedmetadata',setupControls,{...eventOptions,once:true});
   video.src=url;
   if(storeGet("yv_settings",{}).autoplay!==false)playWhenReady();
   else video.addEventListener('loadedmetadata',playWhenReady,{...eventOptions,once:true});
  }

 };
 for(const sub of (data.subtitles||[])){if(sub?.file||sub?.url){const track=document.createElement('track');track.kind='subtitles';track.label=sub.label||sub.lang||'Subtitle';track.srclang=(sub.lang||'en').slice(0,2);track.src=sub.file||sub.url;video.append(track)}}
 const updateCaptions=()=>{const select=$id('yvCaptions');if(!select)return;const value=select.value;select.innerHTML='<option value="-1">Off</option>';for(const [i,track] of [...video.textTracks].entries()){const opt=document.createElement('option');opt.value=String(i);opt.textContent=track.label||track.language||'Subtitle '+(i+1);select.append(opt)}select.value=[...select.options||[]].some(o=>o.value===value)?value:'-1';select.disabled=video.textTracks.length===0};
 setupControls();
 // Refresh once the browser exposes the track list, including HLS-provided captions.
 if(video.textTracks?.addEventListener){video.textTracks.addEventListener('addtrack',updateCaptions);video.textTracks.addEventListener('removetrack',updateCaptions);video.addEventListener('loadedmetadata',updateCaptions);updateCaptions()}
 if(isHdPair){$$('[data-hd-index]',extras).forEach(button=>button.addEventListener('click',()=>{const index=Number(button.dataset.hdIndex);if(index<0||index>=activeStreams.length)return;activeIndex=index;sourceRetries=[0,0];setMessage(`Selecting ${activeStreams[index].label}…`);startSource(true)}))}
 video.addEventListener('dblclick',()=>{const box=player.querySelector('.yv-player-frame');if(document.fullscreenElement)document.exitFullscreen?.()?.catch?.(()=>{});else box.requestFullscreen?.()?.catch?.(()=>{})});
 window.__yvPlaybackCleanup=()=>{attemptToken++;clearTimeout(startupTimer);ui?.destroy();video.textTracks?.removeEventListener?.('addtrack',updateCaptions);video.textTracks?.removeEventListener?.('removetrack',updateCaptions);video.removeEventListener('loadedmetadata',updateCaptions);destroySource()};
 if($('#currentEpisode'))$('#currentEpisode').textContent=`${candidate.title||`Episode ${candidate.number}`} · ${lang.toUpperCase()}`;
 startSource(false);
}

function loadSettings(){
 const el=$("#settingsForm"),saved=storeGet("yv_settings",{}),autoplay=$("#settingAutoplay");
 if(autoplay)autoplay.checked=saved.autoplay!==false;
 el?.addEventListener("submit",e=>{e.preventDefault();try{storeSet("yv_settings",{...saved,autoplay:autoplay.checked});toast("Playback preferences saved")}catch{toast("Preferences could not be saved")}});
 $("#clearCatalogueCache")?.addEventListener("click",()=>{catalogueCache={};try{localStorage.removeItem(catalogueCacheKey);$("#cacheNotice").textContent="Anime listings will refresh on your next visit."}catch{$("#cacheNotice").textContent="Anime listings will refresh on this page."}});
}
function loadProfile(){const el=$("#profileForm");if(!el)return;const p=storeGet("yv_profile",{});if($("#profileName"))$("#profileName").value=p.name||"";if($("#profileBio"))$("#profileBio").value=p.bio||"";el.addEventListener("submit",e=>{e.preventDefault();storeSet("yv_profile",{name:$("#profileName").value.trim(),bio:$("#profileBio").value.trim()});toast("Profile saved")})}
function setupRevealMotion(){
 if($("#yvScrollProgress"))return;
 const bar=document.createElement("div");bar.id="yvScrollProgress";bar.className="scroll-progress";bar.setAttribute("aria-hidden","true");document.body.append(bar);
 let ticking=false;const update=()=>{const max=document.documentElement.scrollHeight-innerHeight;bar.style.transform=`scaleX(${max>0?Math.min(1,Math.max(0,scrollY/max)):0})`;document.body.classList.toggle("is-scrolled",scrollY>100);ticking=false};
 window.addEventListener("scroll",()=>{if(!ticking){ticking=true;requestAnimationFrame(update)}},{passive:true});window.addEventListener("resize",update,{passive:true});update();
}
function init(){
 initChrome();setupPrism();setupRevealMotion();
 if(page==="index.html")loadHome();
 if(page==="browse.html")loadBrowse();
 if(page==="schedule.html")loadSchedule();
 if(page==="detail.html")loadDetail();
 if(page==="my-list.html")loadListPage();
 if(page==="history.html")loadHistory();
 if(page==="watch.html")loadWatch();
 if(page==="settings.html")loadSettings();
 if(page==="profile.html")loadProfile();
 if(page==="community.html"){$("#communityNoteForm")?.addEventListener("submit",e=>{e.preventDefault();const name=$("#communityName").value.trim()||"Night Owl",msg=$("#communityMessage").value.trim();if(!msg)return;const notes=storeGet("yv_community",[]);notes.unshift({name,msg,date:new Date().toLocaleDateString()});storeSet("yv_community",notes.slice(0,30));$("#communityMessage").value="";renderCommunity()});renderCommunity()}
}
function renderCommunity(){const list=$("#communityNotes");if(!list)return;const notes=storeGet("yv_community",[]);list.innerHTML=notes.length?notes.map(n=>`<article class="comment-item"><div class="comment-avatar">${escapeHTML(n.name.slice(0,1).toUpperCase())}</div><div><div class="comment-meta"><span class="comment-name">${escapeHTML(n.name)}</span><span class="comment-time">${escapeHTML(n.date)}</span></div><p class="comment-text">${escapeHTML(n.msg)}</p></div></article>`).join(""):'<div class="comment-empty">Be the first to leave a community note.</div>'}
document.addEventListener("DOMContentLoaded",init);
})();