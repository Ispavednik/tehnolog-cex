const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const U=require('../www/update-core.js'),V=require('../version.json');
const tag=U.tagFor('9.9.9',V.versionCode+1,'test'),urls=U.assetsFor(tag),cert='b'.repeat(64);
const release={tag_name:tag,draft:false,prerelease:true,assets:[{name:'update.json',browser_download_url:urls.manifest},{name:'app-release.apk',browser_download_url:urls.apk}]};
const meta={schema:1,packageName:U.PKG,...U.tagInfo(tag),apkUrl:urls.apk,sha256:'a'.repeat(64),certificateSha256:cert,size:1234,notes:'Тест'};
const source=fs.readFileSync(require.resolve('../www/update-ui.js'),'utf8');
function setup(overrides={},httpOverride={}){
 const nodes=new Map(),timers=[],downloads=[];
 function el(id){if(!nodes.has(id))nodes.set(id,{hidden:true,disabled:false,handlers:{},addEventListener(k,f){this.handlers[k]=f;}});return nodes.get(id);}
 const updater={getInfo:async()=>({...V,certificateSha256:cert}),addListener:async()=>({remove:async()=>{}}),downloadAndInstall:async m=>{downloads.push(m);return {status:'installerOpened'};},...overrides};
 const http={get:async({url})=>({status:200,data:url===urls.manifest?meta:[release]}),...httpOverride};
 vm.runInNewContext(source,{window:{TechnoUpdate:U,TechnoAppVersion:V,Capacitor:{isNativePlatform:()=>true,registerPlugin:n=>n==='TechnoUpdater'?updater:http}},document:{getElementById:el,addEventListener(){},visibilityState:'visible'},localStorage:{getItem:()=>JSON.stringify({channel:'test'}),setItem(){}},setTimeout:(fn,ms)=>{if(ms===1500){timers.push(fn);return 0;}return setTimeout(fn,5);},clearTimeout,Date});
 return {el,downloads,run:()=>timers[0]()};
}
(async()=>{
 const a=setup({addListener:()=>new Promise(()=>{})});
 await a.run();
 assert.equal(a.el('update-install').hidden,false);
 const installing=a.el('update-install').handlers.click();
 await Promise.race([installing,new Promise(r=>setTimeout(r,30))]);
 assert.equal(a.downloads.length,1,'A stuck progress listener must not prevent APK installation');
 assert.match(a.el('update-status').textContent,/Открыт системный установщик/);
 const b=setup({getInfo:()=>new Promise(()=>{})});
 const checking=b.run();
 await Promise.race([checking,new Promise(r=>setTimeout(r,30))]);
 assert.equal(b.el('update-check').disabled,false,'A hung Android info request must not permanently disable retry');
 assert.match(b.el('update-status').textContent,/Android|верси/);
 const c=setup({addListener:async()=>{throw Error('events unavailable');},downloadAndInstall:async()=>({status:'permissionRequired'})});
 await c.run();await c.el('update-install').handlers.click();
 assert.equal(c.el('update-permission').hidden,false);
 assert.match(c.el('update-status').textContent,/разрешение/);
 const d=setup({},{get:()=>new Promise(()=>{})});
 await d.run();assert.equal(d.el('update-check').disabled,false);
 assert.match(d.el('update-status').textContent,/GitHub не ответил/);
 console.log('PASS: hung progress listener and Android info bridge do not block updates');
})().catch(e=>{console.error(e);process.exitCode=1;});
