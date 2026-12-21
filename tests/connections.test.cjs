const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const C=require('../www/connection-store.js');
const defaults={provider:'anymodel',endpoint:C.DEFAULTS.anymodel,apiKey:'',model:'',applyMode:'confirm',skill:'skill'};
const old={...defaults,apiKey:'fake-test-key',model:'model-1',followUp:true};
function storage(initial={},events=[]){const map=new Map(Object.entries(initial));return {getItem:k=>map.get(k)??null,setItem(k,v){events.push('set:'+k);map.set(k,v);},removeItem(k){events.push('remove:'+k);map.delete(k);},map};}
function bridge(events=[],initial=''){let payload=initial;return {async load(){events.push('load');return {payload};},async save(v){events.push('save');payload=v.payload;},payload:()=>payload};}
(async()=>{
 const events=[],s=storage({[C.LEGACY]:JSON.stringify(old)},events),p=bridge(events);
 const app=C.create({storage:s,native:true,plugin:p,defaults});
 let v=await app.load();
 assert.equal(v.profiles[0].apiKey,old.apiKey);assert.equal(v.profiles[0].model,old.model);assert(v.profiles[0].followUp);
 assert.deepEqual(events,['load','save','load','remove:'+C.LEGACY]);assert.equal(s.getItem(C.LEGACY),null);
 assert.equal(s.getItem(C.META),null);
 v=await app.save(C.upsert(v,{...defaults,id:'custom',name:'Custom',provider:'openai',endpoint:'https://provider.test/v1/models',apiKey:'other-test-key',model:'custom-model'}));
 assert.equal(v.active,'custom');assert.equal(v.profiles[1].endpoint,'https://provider.test/v1');
 v=await app.save(C.select(v,'legacy'));assert.equal(v.profiles.find(x=>x.id===v.active).apiKey,old.apiKey);
 const reopened=C.create({storage:s,native:true,plugin:p,defaults});assert.deepEqual(await reopened.load(),v);
 assert.throws(()=>C.upsert(v,{...v.profiles[1],name:v.profiles[0].name.toUpperCase()}));
 for(const endpoint of ['http://provider.test','https://a:b@provider.test','https://provider.test/?x=1','https://provider.test/#test'])assert.throws(()=>C.profile({...v.profiles[1],endpoint}));
 v=await reopened.save(C.drop(v,'legacy',defaults));assert.equal(v.active,'custom');assert(!p.payload().includes(old.apiKey));
 v=await reopened.save(C.drop(v,'custom',defaults));assert.equal(v.profiles.length,1);assert.equal(v.profiles[0].apiKey,'');
 for(const plugin of [null,{async load(){return {payload:''}},async save(){throw Error('fail')}},{async load(){return {payload:''}},async save(){}}]){
  const ss=storage({[C.LEGACY]:JSON.stringify(old)});
  await assert.rejects(()=>C.create({storage:ss,native:true,plugin,defaults}).load());
  assert.equal(ss.getItem(C.LEGACY),JSON.stringify(old));
 }
 const ss=storage({[C.LEGACY]:JSON.stringify(old)}),browser=C.create({storage:ss,native:false,defaults});
 const bv=await browser.load();assert.equal(bv.profiles[0].apiKey,old.apiKey);assert.equal(ss.getItem(C.LEGACY),null);
 assert(!ss.getItem(C.META).includes(old.apiKey));assert(browser.warning().includes('не сохраняются'));
 const b2=await C.create({storage:ss,native:false,defaults}).load();assert.equal(b2.profiles[0].apiKey,'');assert.equal(b2.profiles[0].model,old.model);
 const s3=storage({[C.LEGACY]:JSON.stringify(old)});s3.setItem=()=>{throw Error('quota')};
 assert.equal((await C.create({storage:s3,native:false,defaults}).load()).profiles[0].apiKey,old.apiKey);assert(s3.getItem(C.LEGACY));
 const s4=storage({[C.LEGACY]:JSON.stringify(old)});const corrupt=bridge([], 'not JSON');
 await assert.rejects(()=>C.create({storage:s4,native:true,plugin:corrupt,defaults}).load());assert(s4.getItem(C.LEGACY));
 // Two arbitrary names may use the same protocol without overwriting each other.
 const a=C.upsert(bv,{...defaults,id:'a',name:'Сервис А',provider:'openai',endpoint:'https://a.test/v1',apiKey:'a-key',model:'a-model'});
 const ab=C.upsert(a,{...defaults,id:'b',name:'Сервис Б',provider:'openai',endpoint:'https://b.test/v1',apiKey:'b-key',model:'b-model'});
 assert.equal(C.select(ab,'a').profiles.find(x=>x.id==='a').apiKey,'a-key');
 assert.equal(C.select(ab,'b').profiles.find(x=>x.id==='b').model,'b-model');
 assert.equal(C.providerForEndpoint(C.DEFAULTS.gemini+'/'),'gemini');
 assert.equal(C.providerForEndpoint('https://generativelanguage.googleapis.com.evil.test/v1beta'),'openai');
 assert.equal(C.providerForEndpoint('https://a.test/v1'),'openai');
 const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
 assert(!html.includes('StorageSafe.set(AI_KEY'));assert(!html.includes('tehnolog_ceh_ai_v2'));
 for(const id of ['ai-provider','ai-provider-name','ai-provider-name-wrap','ai-storage-status'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
 const java=fs.readFileSync(path.join(__dirname,'../native/android/TechnoSecrets.java'),'utf8');
 for(const token of ['AndroidKeyStore','AES/GCM/NoPadding','getNoBackupFilesDir','AtomicFile','payload.equals(decrypt(f))'])assert(java.includes(token));
 console.log('PASS: legacy migration and readback, named connections, restart, delete, failure preservation, browser key redaction and bridge wiring');
})().catch(e=>{console.error(e);process.exitCode=1});
