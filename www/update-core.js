/* Technocekh versioned updates: public release metadata, no credentials. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TechnoUpdate=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const REPO='Ispavednik/tehnolog-cex', PKG='ru.tehnolog.ceh';
  const BASE='https://github.com/'+REPO+'/releases/download/';
  const RELEASES='https://api.github.com/repos/'+REPO+'/releases?per_page=30';
  const MAX_BYTES=150*1024*1024;
  const tagFor=(name,code,channel)=>'v'+name+'-'+code+(channel==='test'?'-test':'');
  function validVersionName(v){return typeof v==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v);}
  function validCode(v){return Number.isInteger(v)&&v>0&&v<=2100000000;}
  function tagInfo(tag){
    const m=typeof tag==='string'&&/^v(\d{1,3}\.\d{1,3}\.\d{1,3})-([1-9]\d{0,9})(-test)?$/.exec(tag);
    return m&&validCode(Number(m[2]))?{versionName:m[1],versionCode:Number(m[2]),channel:m[3]?'test':'stable'}:null;
  }
  function assetsFor(tag){return {manifest:BASE+tag+'/update.json',apk:BASE+tag+'/app-release.apk',release:'https://github.com/'+REPO+'/releases/tag/'+tag};}
  function chooseRelease(releases,current,channel){
    if(!Array.isArray(releases)||!validCode(current)||!['stable','test'].includes(channel))throw Error('Некорректный список релизов');
    return releases.map(r=>{
      if(!r||r.draft!==false||typeof r.prerelease!=='boolean')return null;
      const t=tagInfo(r.tag_name);
      if(!t||t.versionCode<=current||t.channel!==(r.prerelease?'test':'stable')||(channel==='stable'&&t.channel!=='stable'))return null;
      const urls=assetsFor(r.tag_name), a=Array.isArray(r.assets)?r.assets:[];
      if(!a.some(x=>x&&x.name==='update.json'&&x.browser_download_url===urls.manifest)||
         !a.some(x=>x&&x.name==='app-release.apk'&&x.browser_download_url===urls.apk))return null;
      return {...t,...urls,tag:r.tag_name};
    }).filter(Boolean).sort((a,b)=>b.versionCode-a.versionCode||(a.channel==='stable'?-1:1))[0]||null;
  }
  function validateManifest(m,candidate,current){
    if(!m||!candidate||m.schema!==1||m.packageName!==PKG||
       !validVersionName(m.versionName)||!validCode(m.versionCode)||m.versionCode<=current||
       m.versionCode!==candidate.versionCode||m.versionName!==candidate.versionName||m.channel!==candidate.channel||
       candidate.tag!==tagFor(m.versionName,m.versionCode,m.channel)||
       m.apkUrl!==assetsFor(candidate.tag).apk||typeof m.sha256!=='string'||!(/^[a-f0-9]{64}$/).test(m.sha256)||
       typeof m.certificateSha256!=='string'||!(/^[a-f0-9]{64}$/).test(m.certificateSha256)||!Number.isInteger(m.size)||m.size<1||m.size>MAX_BYTES||
       typeof m.notes!=='string'||m.notes.length>4000)throw Error('Метаданные обновления неполные или не совпадают с релизом');
    return {...m,releaseUrl:assetsFor(candidate.tag).release};
  }
  async function checkDetails({current,channel='stable',getJson}){
    const releases=await getJson(RELEASES);
    const candidate=chooseRelease(releases,current,channel);
    if(candidate)return {manifest:validateManifest(await getJson(candidate.manifest),candidate,current),status:'available'};
    const newer=releases.filter(r=>{const t=tagInfo(r&&r.tag_name);return r&&r.draft===false&&t&&t.versionCode>current&&r.prerelease===(t.channel==='test');});
    if(newer.some(r=>channel==='test'||!r.prerelease))return {manifest:null,status:'incomplete'};
    if(channel==='stable'&&chooseRelease(releases,current,'test'))return {manifest:null,status:'test-only'};
    if(newer.length)return {manifest:null,status:'incomplete'};
    return {manifest:null,status:'up-to-date'};
  }
  async function check(options){
    return (await checkDetails(options)).manifest;
  }
  return {REPO,PKG,MAX_BYTES,tagFor,tagInfo,assetsFor,validCode,validVersionName,chooseRelease,validateManifest,check,checkDetails};
});
