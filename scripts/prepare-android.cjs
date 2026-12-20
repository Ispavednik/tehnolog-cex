// Run after npx cap add android, before npx cap sync android.
const fs=require('node:fs'),p=require('node:path');
const root=p.resolve(__dirname,'..'),read=f=>fs.readFileSync(p.join(root,f),'utf8'),write=(f,s)=>{const dest=p.join(root,f);fs.mkdirSync(p.dirname(dest),{recursive:true});fs.writeFileSync(dest,s);};
const v=JSON.parse(read('version.json')),U=require('../www/update-core.js');
if(v.packageName!==U.PKG||!U.validCode(v.versionCode)||!U.validVersionName(v.versionName))throw Error('Invalid version.json');
function replaceOne(s,re,v,label){if((s.match(new RegExp(re.source,'g'))||[]).length!==1)throw Error('Expected one '+label);return s.replace(re,v);}
const grad='android/app/build.gradle';
let g=read(grad);
g=replaceOne(g,/versionCode\s+\d+/,'versionCode '+v.versionCode,'versionCode');
g=replaceOne(g,/versionName\s+"[^"]+"/,'versionName "'+v.versionName+'"','versionName');
write(grad,g);
const dir='android/app/src/main/java/ru/tehnolog/ceh/';
write(dir+'MainActivity.java','package ru.tehnolog.ceh;\nimport android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;\npublic class MainActivity extends BridgeActivity {\n @Override public void onCreate(Bundle state){registerPlugin(TechnoUpdater.class);registerPlugin(TechnoSpeech.class);registerPlugin(TechnoSecrets.class);super.onCreate(state);}\n @Override public void onBackPressed(){if(getBridge()==null||getBridge().getWebView()==null){super.onBackPressed();return;}getBridge().getWebView().evaluateJavascript("typeof window.technoCloseCad === \'function\' && window.technoCloseCad()", result->{if(!"true".equals(result))super.onBackPressed();});}\n}\n');
write(dir+'TechnoUpdater.java',read('native/android/TechnoUpdater.java'));
write(dir+'TechnoSpeech.java',read('native/android/TechnoSpeech.java'));
write(dir+'TechnoSecrets.java',read('native/android/TechnoSecrets.java'));
write(dir+'UpdateFileProvider.java','package ru.tehnolog.ceh;\npublic class UpdateFileProvider extends androidx.core.content.FileProvider {}\n');
const manifest='android/app/src/main/AndroidManifest.xml';
let m=read(manifest);
if(!m.includes('android.permission.RECORD_AUDIO'))m=replaceOne(m,/<application\b/,'<uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <application','application tag');
if(!m.includes('android.speech.RecognitionService')){
 const item='<intent><action android:name="android.speech.RecognitionService" /></intent>';
 if(/<\/queries>/.test(m))m=replaceOne(m,/<\/queries>/,item+'</queries>','queries closing tag');
 else m=replaceOne(m,/<application\b/,'<queries>'+item+'</queries>\n    <application','application tag');
}
if(!m.includes('android.permission.REQUEST_INSTALL_PACKAGES'))m=replaceOne(m,/<application\b/,'<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <application','application tag');
if(!m.includes('android.permission.ACCESS_NETWORK_STATE'))m=replaceOne(m,/<application\b/,'<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />\n    <application','application tag');
if(!m.includes('android:authorities="${applicationId}.updates"'))m=replaceOne(m,/<\/application>/,'<provider android:name="ru.tehnolog.ceh.UpdateFileProvider" android:authorities="${applicationId}.updates" android:exported="false" android:grantUriPermissions="true"><meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/update_paths" /></provider>\n    </application>','application closing tag');
// Slesar PRO: caliper and bent sheet, kept in the adaptive safe area.
m=replaceOne(m,/<application\b[^>]*>/,m.match(/<application\b[^>]*>/)[0].replace(/\sandroid:(?:icon|roundIcon)="[^"]*"/g,'').replace(/>$/,' android:icon="@mipmap/technocekh_launcher" android:roundIcon="@mipmap/technocekh_launcher">'),'application icon');
const ns='http://schemas.android.com/apk/res/android',res='android/app/src/main/res/';
const art='<path android:fillColor="#D9E3ED" android:pathData="M25 36 H83 V46 H57 V60 L52 65 V46 H31 V68 L25 73 Z"/><path android:fillColor="#B4C6D5" android:pathData="M25 36 V27 H31 V32 H39 V36 Z M47 36 V32 H52 V27 H58 V36 Z"/><path android:fillColor="#536A81" android:pathData="M34 37 H49 V47 H34 Z"/><path android:fillColor="#D9E3ED" android:pathData="M36 39 H47 V44 H36 Z"/><path android:fillColor="#142433" android:pathData="M60 37 H61.5 V42 H60 Z M65 37 H66.5 V40 H65 Z M70 37 H71.5 V42 H70 Z M75 37 H76.5 V40 H75 Z M80 37 H81.5 V42 H80 Z"/><path android:fillColor="#00000000" android:strokeColor="#21D0E6" android:strokeWidth="5" android:strokeLineCap="round" android:strokeLineJoin="round" android:pathData="M34 60 H40 Q45 60 45 65 V70 Q45 75 50 75 H79"/>';
const vector=(legacy)=>'<?xml version="1.0" encoding="utf-8"?><vector xmlns:android="'+ns+'" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">'+(legacy?'<path android:fillColor="#142433" android:pathData="M0,0 H108 V108 H0 Z"/>':'')+art+'</vector>\n';
write(res+'drawable/technocekh_launcher_foreground.xml',vector(false));
write(res+'mipmap-anydpi/technocekh_launcher.xml',vector(true));
write(res+'values/technocekh_launcher.xml','<?xml version="1.0" encoding="utf-8"?><resources><color name="technocekh_launcher_background">#142433</color></resources>\n');
write(res+'mipmap-anydpi-v26/technocekh_launcher.xml','<?xml version="1.0" encoding="utf-8"?><adaptive-icon xmlns:android="'+ns+'"><background android:drawable="@color/technocekh_launcher_background"/><foreground android:drawable="@drawable/technocekh_launcher_foreground"/></adaptive-icon>\n');
write(manifest,m);
write('android/app/src/main/res/xml/update_paths.xml','<?xml version="1.0" encoding="utf-8"?><paths xmlns:android="http://schemas.android.com/apk/res/android"><cache-path name="updates" path="updates/" /></paths>\n');
write('www/app-version.js','window.TechnoAppVersion = '+JSON.stringify(v)+';\n');
// Ship the exact tested CAD core and bridge in Capacitor's www web directory.
write('www/cad/sheet-core.js',read('cad/sheet-core.js'));
write('www/bridge/drawing-cad.js',read('bridge/drawing-cad.js'));
write('www/drawing-cad-runtime.js',read('www/drawing-cad-runtime.js'));
console.log('Android updater bridge prepared for '+v.versionName+' / '+v.versionCode);
