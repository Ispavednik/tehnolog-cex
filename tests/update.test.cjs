const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),vm=require('node:vm'),crypto=require('node:crypto');
const U=require('../www/update-core.js'),v=require('../version.json');
function release(name,code,channel='stable'){
 const tag=U.tagFor(name,code,channel),a=U.assetsFor(tag);
 return {tag_name:tag,draft:false,prerelease:channel==='test',assets:[{name:'update.json',browser_download_url:a.manifest},{name:'app-release.apk',browser_download_url:a.apk}]};
}
function manifest(r){
 const t=U.tagInfo(r.tag_name);
 return {schema:1,packageName:U.PKG,...t,apkUrl:U.assetsFor(r.tag_name).apk,sha256:'a'.repeat(64),certificateSha256:'b'.repeat(64),size:1234,notes:'Изменения'};
}
(async()=>{
 let a=release('2.1.0',20100),b=release('2.1.1',20101,'test'),c=release('2.1.2',20102);c.draft=true;
 assert.equal(U.chooseRelease([a,b,c],20000,'stable').versionCode,20100);
 assert.equal(U.chooseRelease([a,b,c],20000,'test').versionCode,20101);
 assert.equal(U.chooseRelease([a],20100,'stable'),null);
 assert.equal(U.chooseRelease([a],20101,'stable'),null);
 assert.equal(U.chooseRelease([{...a,assets:[]}],20000,'stable'),null);
 assert.equal(U.chooseRelease([{...a,prerelease:true}],20000,'stable'),null);
 assert.equal(U.chooseRelease([{...a,assets:[{name:'update.json',browser_download_url:'https://evil.test/update.json'},a.assets[1]]}],20000,'stable'),null);
 assert.equal(U.chooseRelease([{tag_name:'latest-debug',draft:false,prerelease:true,assets:[]}],1,'test'),null);
 const cand=U.chooseRelease([a],20000,'stable'),m=manifest(a);
 assert.equal(U.validateManifest(m,cand,20000).versionCode,20100);
 for(const change of [{packageName:'evil.app'},{versionCode:20101},{versionName:'9.9.9'},{channel:'test'},{apkUrl:'https://evil.test/a.apk'},{sha256:'bad'},{sha256:['a'.repeat(64)]},{certificateSha256:'bad'},{size:U.MAX_BYTES+1},{size:0},{notes:'x'.repeat(4001)}])assert.throws(()=>U.validateManifest({...m,...change},cand,20000),JSON.stringify(change));
 assert.throws(()=>U.validateManifest(m,cand,20100));
 const calls=[];
 const checked=await U.check({current:20000,getJson:async url=>{calls.push(url);return calls.length===1?[a]:m;}});
 assert.equal(checked.versionCode,20100);assert.equal(calls.length,2);
 assert.equal(await U.check({current:20100,getJson:async()=>[a]}),null);
 await assert.rejects(()=>U.check({current:1,getJson:async()=>{throw Error('offline');}}));
 assert.equal((await U.checkDetails({current:20100,getJson:async()=>[a,b]})).status,'test-only');
 assert.equal((await U.checkDetails({current:20000,getJson:async()=>[{...a,assets:[]}]})).status,'incomplete');
 assert.equal((await U.checkDetails({current:20101,getJson:async()=>[a,b]})).status,'up-to-date');
 // Run the actual update UI with a simulated native bridge and legacy preferences.
 const nodes=new Map(), timers=[], requests=[], downloads=[];
 const element=id=>{if(!nodes.has(id))nodes.set(id,{hidden:true,disabled:false,handlers:{},addEventListener(event,fn){this.handlers[event]=fn;}});return nodes.get(id);};
 const legacy={auto:false,wifi:true,channel:'stable'};
 const nextVersion=v.versionName.split('.').map(Number);
 nextVersion[2]++;
 if(nextVersion[2]>999){nextVersion[2]=0;nextVersion[1]++;}
 if(nextVersion[1]>999){nextVersion[1]=0;nextVersion[0]++;}
 const future=release(nextVersion.join('.'),v.versionCode+1),futureMeta=manifest(future);
 const nativeUpdater={getInfo:async()=>({...v,certificateSha256:'b'.repeat(64)}),addListener:async()=>({remove:async()=>{}}),downloadAndInstall:async m=>{downloads.push(m);return {status:'installerOpened'};}};
 const context={window:{TechnoUpdate:U,TechnoAppVersion:v,Capacitor:{isNativePlatform:()=>true,registerPlugin:n=>n==='TechnoUpdater'?nativeUpdater:{get:async({url})=>{requests.push(url);return {status:200,data:url.includes('/releases?')?[future]:futureMeta};}}}},document:{getElementById:element,addEventListener(){},visibilityState:'visible'},localStorage:{getItem:()=>JSON.stringify(legacy),setItem:(k,x)=>{assert.deepEqual(JSON.parse(x),{channel:'stable'});}},setTimeout:(fn,ms)=>ms===1500?timers.push(fn):setTimeout(fn,ms),clearTimeout,Date};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../www/update-ui.js'),'utf8'),context);
 assert.equal(timers.length,1);assert.equal(downloads.length,0);
 await timers[0]();
 assert.equal(requests.length,2);assert.equal(downloads.length,0);
 assert.equal(element('update-ready-btn').hidden,false);
 assert.equal(element('update-install').disabled,false);
 await element('update-install').handlers.click();
 assert.equal(downloads.length,1);assert.equal(downloads[0].wifiOnly,false);

 for(const file of ['update-core.js','update-ui.js','app-version.js'])new vm.Script(fs.readFileSync(path.join(__dirname,'../www',file),'utf8'));
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'techno-update-'));
 try{
   // Isolated fixture; never sign or publish test bytes.
   const apk=path.join(temp,'test.apk'),out=path.join(temp,'update.json'),notes=path.join(temp,'notes.txt');
   fs.writeFileSync(apk,'test bytes');fs.writeFileSync(notes,'Тест');
   execFileSync(process.execPath,[path.join(__dirname,'../scripts/release-metadata.cjs'),apk,'test','b'.repeat(64),out,notes]);
   const meta=JSON.parse(fs.readFileSync(out,'utf8'));
   assert.equal(meta.sha256,crypto.createHash('sha256').update('test bytes').digest('hex'));
   assert.equal(meta.versionCode,v.versionCode);assert.equal(meta.size,10);
   // Android generation fixture based on the Capacitor Gradle/manifest layout.
   const files=['scripts/prepare-android.cjs','www/update-core.js','www/drawing-cad-runtime.js','cad/sheet-core.js','bridge/drawing-cad.js','version.json','native/android/TechnoUpdater.java','native/android/TechnoSpeech.java','native/android/TechnoSecrets.java'];
   for(const f of files){const dest=path.join(temp,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(__dirname,'..',f),dest);}
   const grad=path.join(temp,'android/app/build.gradle'),mf=path.join(temp,'android/app/src/main/AndroidManifest.xml');
   fs.mkdirSync(path.dirname(mf),{recursive:true});fs.writeFileSync(grad,'android { defaultConfig { versionCode 1\n versionName "1.0" } }');
   fs.writeFileSync(mf,'<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application><provider android:name="androidx.core.content.FileProvider" android:authorities="old"/></application></manifest>');
   for(let i=0;i<2;i++)execFileSync(process.execPath,[path.join(temp,'scripts/prepare-android.cjs')]);
   const xml=fs.readFileSync(mf,'utf8'),g=fs.readFileSync(grad,'utf8');
   assert(g.includes('versionCode '+v.versionCode));assert(g.includes('versionName "'+v.versionName+'"'));
   assert.equal((xml.match(/REQUEST_INSTALL_PACKAGES/g)||[]).length,1);assert.equal((xml.match(/ru.tehnolog.ceh.UpdateFileProvider/g)||[]).length,1);
   assert(xml.includes('android:authorities="${applicationId}.updates"'));
   assert.equal((xml.match(/android:icon="@mipmap\/technocekh_launcher"/g)||[]).length,1);
   assert.equal((xml.match(/android:roundIcon="@mipmap\/technocekh_launcher"/g)||[]).length,1);
   for(const file of ['drawable/technocekh_launcher_foreground.xml','mipmap-anydpi/technocekh_launcher.xml','mipmap-anydpi-v26/technocekh_launcher.xml','values/technocekh_launcher.xml'])assert.ok(fs.readFileSync(path.join(temp,'android/app/src/main/res',file),'utf8').includes('http://schemas.android.com/apk/res/android')||file.startsWith('values/'));
   assert(fs.readFileSync(path.join(temp,'android/app/src/main/java/ru/tehnolog/ceh/MainActivity.java'),'utf8').includes('registerPlugin(TechnoUpdater.class)'));
   assert(fs.readFileSync(path.join(temp,'android/app/src/main/java/ru/tehnolog/ceh/MainActivity.java'),'utf8').includes('registerPlugin(TechnoSecrets.class)'));
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
 const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
 for(const id of ['main-menu','update-menu-btn','update-ready-btn','update-indicator','update-modal','update-check','update-install','update-permission','update-progress'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
 assert(!html.includes('id="update-auto"')&&!html.includes('id="update-wifi"'));
 assert(!fs.readFileSync(path.join(__dirname,'../native/android/TechnoUpdater.java'),'utf8').includes('wifiOnly'));
 console.log('PASS: update channels, downgrade rejection, malicious metadata, offline, SHA-256, version/manifest injection and UI wiring');
})().catch(e=>{console.error(e);process.exitCode=1;});

