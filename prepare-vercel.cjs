'use strict';
// Vercel build: publish only the existing visitor-facing files.
// Never copy server code, secrets or the local companion service into public/.
const fs=require('node:fs'),path=require('node:path');
const root=__dirname,publicDir=path.join(root,'public');
const pages=['index','about','browse','community','detail','help','history','my-list','offline','privacy','profile','schedule','settings','terms','watch'];
const templates={};
fs.mkdirSync(publicDir,{recursive:true});
for(const name of pages){
 const file=name+'.html';templates[name]=fs.readFileSync(path.join(root,file),'utf8');
 fs.copyFileSync(path.join(root,file),path.join(publicDir,file));
}
for(const name of ['manifest.webmanifest','sw.js'])fs.copyFileSync(path.join(root,name),path.join(publicDir,name));
function copyAssets(dir,rel='assets'){
 for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  if(entry.isSymbolicLink()||entry.name.startsWith('.'))continue;
  const source=path.join(dir,entry.name),dest=path.join(publicDir,rel,entry.name);
  if(entry.isDirectory())copyAssets(source,path.join(rel,entry.name));
  else if(/\.(css|js|svg|webp|png|jpg|jpeg|woff2?|ttf|txt)$/i.test(entry.name)){
   fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(source,dest);
  }
 }
}
copyAssets(path.join(root,'assets'));
fs.writeFileSync(path.join(root,'vercel-pages.cjs'),"'use strict';\nmodule.exports="+JSON.stringify(templates)+";\n");
console.log('Prepared '+pages.length+' public pages and their assets.');
