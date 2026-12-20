'use strict';
const assert=require('node:assert/strict');
const {verifyBadging}=require('../scripts/verify-apk-badging.cjs');
const v={packageName:'ru.tehnolog.ceh',versionCode:20102,versionName:'2.1.2'};
const good="package: name='ru.tehnolog.ceh' versionCode='20102' versionName='2.1.2' platformBuildVersionName='14' compileSdkVersion='34'\nsdkVersion:'23'\n";
assert.equal(verifyBadging(good,v).versionName,'2.1.2');
assert.equal(verifyBadging(good.replaceAll('\n','\r\n'),v).name,v.packageName);
for(const bad of [good.replace('2.1.2','2.1.1'),good.replace('20102','20101'),good.replace('ru.tehnolog.ceh','other.app'),good.replace("versionName='2.1.2'","versionName=''"),good+"application-debuggable\n",good+"application-debuggable: 'true'\n",good+good,good.replace("versionName='2.1.2'","versionName='2.1.2' versionName='2.1.1'")])assert.throws(()=>verifyBadging(bad,v));
console.log('PASS: quoted APK badging fields, wrong version/package, duplicate fields and debug rejection');
