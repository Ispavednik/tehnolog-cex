/* Run on the owner's PC, never in an Actions runner. No secret is committed. */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const {spawnSync} = require('node:child_process');

const REPO = 'Ispavednik/tehnolog-cex';
const BRANCH = 'work/compact-technocekh';
const MARKER = 'release/candidate-request.json';
const ALIAS = 'technocekh-release';
const SECRET_NAMES = ['TECHNO_KEYSTORE_B64','TECHNO_KEYSTORE_PASSWORD','TECHNO_KEY_PASSWORD','TECHNO_KEY_ALIAS'];
const PIN_NAME = 'TECHNO_CERT_SHA256';
const base = process.platform === 'win32' ? process.env.LOCALAPPDATA : (process.env.XDG_DATA_HOME || path.join(os.homedir(),'.local','share'));
const dir = path.join(base || os.homedir(),'TechnoCekh','signing');
const file = path.join(dir,'technocekh-release.p12');

function run(cmd,args,{input,env=process.env,raw=false,interactive=false,allowFailure=false}={}) {
  const result = spawnSync(cmd,args,{input,env,encoding:raw?null:'utf8',stdio:interactive?'inherit':['pipe','pipe','pipe'],windowsHide:!interactive,maxBuffer:4*1024*1024});
  if (result.error || result.status!==0) {
    if (allowFailure) return null;
    // Never echo CLI stderr: a credential could appear in a diagnostic.
    throw Error(cmd+' failed at '+args.slice(0,2).join(' ')+'; check prerequisites and permissions.');
  }
  return result.stdout;
}
function gh(args,opts) { return run('gh',args,opts); }
function json(args) { return JSON.parse(gh(args)); }
function keytool(args,password,raw=false) {
  return run('keytool',args,{raw,env:{...process.env,TECHNO_LOCAL_KS_PASS:password}});
}
function promptHidden(label) {
  return new Promise((resolve,reject)=>{
    if (!process.stdin.isTTY || !process.stdin.setRawMode) return reject(Error('Run from an interactive terminal.'));
    let value='';
    const stdin=process.stdin;
    process.stdout.write(label);
    readline.emitKeypressEvents(stdin);
    function finish(err) {
      stdin.removeListener('keypress',handler); stdin.setRawMode(false); stdin.pause();
      process.stdout.write('\n');
      if(err)reject(err);else resolve(value);
    }
    function handler(str,key={}) {
      if(key.ctrl&&key.name==='c')return finish(Error('Cancelled.'));
      if(key.name==='return'||key.name==='enter')return finish();
      if(key.name==='backspace') { value=value.slice(0,-1);return; }
      if(!key.ctrl&&!key.meta&&str&&/^[\x20-\x7e]+$/.test(str)) value+=str;
    }
    stdin.setRawMode(true);stdin.resume();stdin.on('keypress',handler);
  });
}
function getPin(password) {
  const cert=keytool(['-exportcert','-alias',ALIAS,'-keystore',file,'-storetype','PKCS12','-storepass:env','TECHNO_LOCAL_KS_PASS'],password,true);
  return crypto.createHash('sha256').update(cert).digest('hex');
}
function repoContents(p) {
  return json(['api','repos/'+REPO+'/contents/'+p+'?ref='+encodeURIComponent(BRANCH)]);
}
function decodeFile(x) {return JSON.parse(Buffer.from(x.content,'base64').toString('utf8'));}
async function main() {
  console.log('TechnoCekh: one-time release signing setup.');
  run('keytool',['-help']);
  run('gh',['--version']);
  if(gh(['auth','status','--hostname','github.com'],{allowFailure:true})===null)
    gh(['auth','login','--hostname','github.com','--web','--git-protocol','https'],{interactive:true});
  const login=gh(['api','user','--jq','.login']).trim();
  if(login.toLowerCase()!=='ispavednik')throw Error('Sign in as repository owner Ispavednik before continuing.');
  const admin=gh(['api','repos/'+REPO,'--jq','.permissions.admin']).trim();
  if(admin!=='true')throw Error('Repository administrator access is required.');
  const remoteSecrets=json(['secret','list','--repo',REPO,'--json','name']).map(x=>x.name);
  const remoteVars=json(['variable','list','--repo',REPO,'--json','name']).map(x=>x.name);
  const pin=remoteVars.includes(PIN_NAME)?gh(['api','repos/'+REPO+'/actions/variables/'+PIN_NAME,'--jq','.value']).trim().toLowerCase():'';
  const exists=fs.existsSync(file);
  const configured=SECRET_NAMES.some(x=>remoteSecrets.includes(x));
  if(!exists&&(configured||pin))throw Error('Signing is already configured. Restore your original keystore instead of replacing it.');
  if(configured&&!pin)throw Error('Existing signing secrets have no certificate pin; inspect repository settings before replacing anything.');
  if(!exists) {
    const releases=json(['api','repos/'+REPO+'/releases?per_page=100']);
    if(releases.some(x=>/^v\d+\.\d+\.\d+-\d+(-test)?$/.test(x.tag_name||'')))
      throw Error('A versioned release exists. Restore the established key, do not create a new identity.');
  }
  console.log('Keystore: '+file);
  console.log(exists?'Enter the existing keystore password.':'Choose a strong password (16+ ASCII characters). Save it in your own password manager.');
  let password=await promptHidden('Password (hidden): ');
  if(!exists) {
    if(password.length<16||!/^[\x21-\x7e]+$/.test(password))throw Error('Use at least 16 printable non-space ASCII characters.');
    if(password!==await promptHidden('Repeat password (hidden): '))throw Error('Passwords do not match.');
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    // No -storepass or -keypass plaintext argument; the child reads a transient environment variable.
    keytool(['-genkeypair','-keyalg','RSA','-keysize','3072','-sigalg','SHA256withRSA','-validity','10950','-alias',ALIAS,'-dname','CN=TechnoCekh Release, O=TechnoCekh','-storetype','PKCS12','-keystore',file,'-storepass:env','TECHNO_LOCAL_KS_PASS','-keypass:env','TECHNO_LOCAL_KS_PASS'],password);
    if(process.platform!=='win32')fs.chmodSync(file,0o600);
  }
  const actual=getPin(password);
  if(pin&&pin!==actual)throw Error('Local key does not match the established GitHub certificate. No remote changes made.');
  const version=decodeFile(repoContents('version.json'));
  if(!Number.isInteger(version.versionCode)||!/^\d+\.\d+\.\d+$/.test(version.versionName))throw Error('Invalid release version.');
  const marker=repoContents(MARKER);
  // Set a public fingerprint first. A partial upload can be retried only with the same local key.
  if(!pin)gh(['variable','set',PIN_NAME,'--repo',REPO,'--body',actual]);
  const secretValues=[fs.readFileSync(file).toString('base64'),password,password,ALIAS];
  try {
    for(let i=0;i<SECRET_NAMES.length;i++) {
      gh(['secret','set',SECRET_NAMES[i],'--repo',REPO],{input:secretValues[i]});
      console.log('Configured '+SECRET_NAMES[i]);
    }
  } finally {secretValues.fill('');password='';}
  const installed=json(['secret','list','--repo',REPO,'--json','name']).map(x=>x.name);
  if(!SECRET_NAMES.every(x=>installed.includes(x))||gh(['api','repos/'+REPO+'/actions/variables/'+PIN_NAME,'--jq','.value']).trim()!==actual)
    throw Error('Signing settings were not verified.');
  const request={requested:true,versionName:version.versionName,versionCode:version.versionCode,requestId:crypto.randomUUID(),requestedAt:new Date().toISOString()};
  // This public commit contains no credentials and triggers a read-only signed candidate build, not publication.
  const payload={message:'Request signed acceptance candidate '+version.versionName,branch:BRANCH,sha:marker.sha,content:Buffer.from(JSON.stringify(request,null,2)+'\n').toString('base64')};
  gh(['api','--method','PUT','repos/'+REPO+'/contents/'+MARKER,'--input','-'],{input:JSON.stringify(payload)});
  console.log('Signing configuration verified. Candidate build requested.');
  console.log('Back up the encrypted keystore from '+file+' on a separate secure device. Keep its password separately.');
  console.log('Do not remove the old phone app until projects and chat data have been backed up and restored in a test.');
  console.log('https://github.com/'+REPO+'/actions');
}
if(require.main===module)main().catch(e=>{console.error('Stopped: '+e.message);process.exitCode=1;});
