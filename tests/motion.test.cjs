'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const directory=path.resolve(__dirname,'..'),source=fs.readFileSync(path.join(directory,'assets/motion.js'),'utf8');
function harness(initial={},systemReduced=false,blocked=false){
 const values=new Map(Object.entries(initial)),root={dataset:{}},listeners={},mediaListeners={},documentListeners={};let dispatches=0;
 const mockMedia={matches:systemReduced,addEventListener:(k,f)=>mediaListeners[k]=f};
 const document={documentElement:root,readyState:'loading',body:null,querySelectorAll:()=>[],addEventListener:(k,f)=>documentListeners[k]=f,dispatchEvent:()=>dispatches++};
 const window={addEventListener:(k,f)=>listeners[k]=f};
 const localStorage={getItem:k=>{if(blocked)throw Error('storage blocked');return values.get(k)??null},setItem:(k,v)=>{if(blocked)throw Error('storage blocked');values.set(k,v)}};
 vm.runInNewContext(source,{window,document,localStorage,matchMedia:()=>mockMedia,Event:class{},setTimeout,clearTimeout});
 return {api:window.YoruMotion,values,root,setReduced(v){mockMedia.matches=v;mediaListeners.change()},storageChange(){listeners.storage({key:'yv_motion_level'})},dispatches:()=>dispatches};
}
test('motion level defaults to full and persists every explicit preference',()=>{
 const h=harness();assert.equal(h.api.level(),'full');assert.equal(h.root.dataset.motion,'full');
 h.api.set('subtle');assert.equal(h.api.level(),'subtle');assert.equal(h.api.full(),false);assert.equal(h.api.enabled(),true);assert.equal(h.values.get('yv_motion_level'),'subtle');
 h.api.set('off');assert.equal(h.api.enabled(),false);assert.equal(h.values.get('yv_nova_motion'),'false');
 h.api.set('unknown');assert.equal(h.api.level(),'off');assert.equal(h.values.get('yv_motion_level'),'off');
});
test('motion preserves legacy Nova disabled preference and handles blocked storage',()=>{
 assert.equal(harness({yv_nova_motion:'false'}).api.level(),'off');
 const h=harness({},false,true);h.api.set('subtle');assert.equal(h.api.level(),'subtle');
});
test('system reduced motion overrides saved choice without overwriting it',()=>{
 const h=harness({yv_motion_level:'full'},true);assert.equal(h.api.level(),'off');assert.equal(h.api.preference(),'full');
 h.setReduced(false);assert.equal(h.api.level(),'full');
 h.api.set('subtle');h.setReduced(true);assert.equal(h.api.level(),'off');assert.equal(h.values.get('yv_motion_level'),'subtle');
 h.setReduced(false);assert.equal(h.api.level(),'subtle');
});
test('preference changes from another tab update the current page',()=>{
 const h=harness();h.values.set('yv_motion_level','off');h.storageChange();assert.equal(h.api.level(),'off');
 h.values.set('yv_motion_level','full');h.storageChange();assert.equal(h.api.level(),'full');
});
test('all 15 HTML pages include the same local motion system and offline cache includes it',()=>{
 const pages=fs.readdirSync(directory).filter(f=>f.endsWith('.html'));assert.equal(pages.length,15);
 for(const p of pages){const text=fs.readFileSync(path.join(directory,p),'utf8');assert.equal((text.match(/src="assets\/motion\.js"/g)||[]).length,1,p);assert.equal((text.match(/href="assets\/motion\.css"/g)||[]).length,1,p)}
 const sw=fs.readFileSync(path.join(directory,'sw.js'),'utf8');assert.match(sw,/assets\/motion\.js/);assert.match(sw,/assets\/motion\.css/);
});
