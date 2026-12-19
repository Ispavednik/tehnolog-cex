// Usage: node scripts/release-metadata.cjs apk channel certificate-sha256 output-json notes-file
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const U=require('../www/update-core.js'),v=require('../version.json');
const [apk,channel,cert,out,notesFile]=process.argv.slice(2);
if(!apk||!out||!notesFile||!['stable','test'].includes(channel)||!/^[a-f0-9]{64}$/.test(cert||''))throw Error('Invalid release parameters');
const data=fs.readFileSync(apk),notes=fs.readFileSync(notesFile,'utf8').trim();
if(!notes||notes.length>4000||v.packageName!==U.PKG||!U.validCode(v.versionCode)||!U.validVersionName(v.versionName))throw Error('Invalid release info');
const tag=U.tagFor(v.versionName,v.versionCode,channel);
const candidate={...U.tagInfo(tag),tag};
const meta={...v,channel,apkUrl:U.assetsFor(tag).apk,sha256:crypto.createHash('sha256').update(data).digest('hex'),certificateSha256:cert,size:data.length,notes};
U.validateManifest(meta,candidate,0);
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(meta,null,2)+'\n');
console.log(tag);
