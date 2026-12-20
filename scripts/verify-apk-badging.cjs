'use strict';
const fs=require('node:fs');
function verifyBadging(text,version){
  const lines=text.split(/\r?\n/);
  const packages=lines.filter(line=>line.startsWith('package: '));
  if(packages.length!==1)throw Error('Expected exactly one APK package line');
  const fields=Object.create(null);
  for(const m of packages[0].matchAll(/(?:^|\s)(name|versionCode|versionName)='([^']*)'(?=\s|$)/g)){
    if(Object.hasOwn(fields,m[1]))throw Error('Duplicate APK metadata field: '+m[1]);
    fields[m[1]]=m[2];
  }
  if(fields.name!==version.packageName||fields.versionCode!==String(version.versionCode)||fields.versionName!==version.versionName)
    throw Error('APK metadata mismatch: expected '+JSON.stringify([version.packageName,String(version.versionCode),version.versionName])+' got '+JSON.stringify([fields.name,fields.versionCode,fields.versionName]));
  if(lines.some(line=>/^application-debuggable(?:\s|:|$)/.test(line)))throw Error('Debuggable APK is not a release');
  return fields;
}
if(require.main===module){
  const version=require('../version.json');
  verifyBadging(fs.readFileSync(process.argv[2],'utf8'),version);
  console.log('APK package, code, version and non-debuggable status verified.');
}
module.exports={verifyBadging};
