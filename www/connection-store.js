(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TechnoConnections=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const LEGACY='tehnolog_ceh_ai_v2',META='tehnolog_ceh_connections_v1',MAX=12,PROVIDERS=['anymodel','openrouter','openai','gemini'];
 const DEFAULTS={anymodel:'https://anymodel.org/v1',openrouter:'https://openrouter.ai/api/v1',gemini:'https://generativelanguage.googleapis.com/v1beta',openai:''};
 const clone=v=>JSON.parse(JSON.stringify(v));
 function endpoint(provider,value){
  if(provider==='gemini')return DEFAULTS.gemini;
  const raw=String(value||DEFAULTS[provider]||'').trim();
  if(!raw&&provider==='openai')return '';
  const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('Укажите HTTPS URL без логина, параметров и фрагмента');
  u.pathname=u.pathname.replace(/\/+$/,'').replace(/\/(chat\/completions|models)$/,'')||'/';
  return u.href.replace(/\/$/,'');
 }
 function providerForEndpoint(url){
  try{
   const normalized=endpoint('openai',url);
   if(normalized===DEFAULTS.gemini)return 'gemini';
   if(normalized===DEFAULTS.anymodel)return 'anymodel';
   if(normalized===DEFAULTS.openrouter)return 'openrouter';
  }catch(_){}
  return 'openai';
 }
 function identity(provider,url){return provider+'|'+endpoint(provider,url);}
 function string(v,max,label){if(typeof v!=='string'||v.length>max)throw Error('Некорректное поле: '+label);return v;}
 function profile(value,defaults={}){
  const v={...defaults,...value};if(!PROVIDERS.includes(v.provider))throw Error('Неизвестный провайдер');
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(v.id||''))throw Error('Некорректный ID подключения');
  const name=string(v.name,60,'название').trim();if(!name)throw Error('Введите название подключения');
  const ep=endpoint(v.provider,v.endpoint);
  const out={id:v.id,name,provider:v.provider,endpoint:ep,model:string(v.model||'',256,'модель').trim(),apiKey:string(v.apiKey||'',8192,'API-ключ').trim(),applyMode:['analysis','confirm','auto'].includes(v.applyMode)?v.applyMode:'confirm',followUp:v.followUp===true,contextMode:['auto','chat','project'].includes(v.contextMode)?v.contextMode:'auto',timeoutSec:[60,120,180,300].includes(v.timeoutSec)?v.timeoutSec:120,skill:string(v.skill||'',32768,'скилл')};
  if([defaults.legacySkill,...(Array.isArray(defaults.previousSkills)?defaults.previousSkills:[])].some(v=>typeof v==='string'&&out.skill.trim()===v.trim()))out.skill=defaults.skill||'';
  if(!ep&&out.apiKey)throw Error('Сначала укажите URL');
  return out;
 }
 function vault(v,defaults={}){
  if(!v||v.schema!==1||!Array.isArray(v.profiles)||!v.profiles.length||v.profiles.length>MAX)throw Error('Некорректное хранилище подключений');
  const profiles=v.profiles.map(p=>profile(p,defaults)),ids=new Set(profiles.map(p=>p.id)),names=new Set(profiles.map(p=>p.name.toLowerCase()));
  if(ids.size!==profiles.length||names.size!==profiles.length||!ids.has(v.active))throw Error('Повторяющиеся или неизвестные подключения');
  return {schema:1,active:v.active,profiles};
 }
 function redact(v){const out=clone(v);out.profiles.forEach(p=>{p.apiKey='';});return out;}
 function defaultVault(defaults){const p=profile({...defaults,id:'default',name:'AnyModel'},defaults);return {schema:1,active:p.id,profiles:[p]};}
 function legacyProfile(raw,defaults){
  if(!raw)return null;const p=JSON.parse(raw);
  if(!p||typeof p!=='object'||Array.isArray(p))throw Error('Старые настройки не распознаны');
  return profile({...defaults,...p,id:'legacy',name:'Основное подключение'},defaults);
 }
 function mergeLegacy(v,old){
  if(!old)return v;
  if(v.profiles.some(p=>p.apiKey===old.apiKey&&p.provider===old.provider&&p.endpoint===old.endpoint))return v;
  if(v.profiles.length>=MAX)throw Error('Сначала освободите место для переноса старого подключения');
  const x=clone(v);let i=1;while(x.profiles.some(p=>p.id===old.id||p.name.toLowerCase()===old.name.toLowerCase())){old={...old,id:'legacy_'+i,name:'Импортированное '+i};i++;}
  x.profiles.push(old);return x;
 }
 function create(options){
  const storage=options.storage,plugin=options.plugin,native=options.native===true,defaults=options.defaults;
  let current=null,loaded=false,queue=Promise.resolve(),warning='';
  function read(k){try{return storage&&storage.getItem(k);}catch(_){return null;}}
  function remove(k){try{if(!storage)return false;storage.removeItem(k);return storage.getItem(k)===null;}catch(_){return false;}}
  function writeMeta(v){try{if(!storage)return false;const val=JSON.stringify(redact(v));storage.setItem(META,val);return storage.getItem(META)===val;}catch(_){return false;}}
  async function persist(next){
   next=vault(next,defaults);
   if(native){
    if(!plugin)throw Error('Защищённое Android-хранилище недоступно');
    const payload=JSON.stringify(next);await plugin.save({payload});
    const check=await plugin.load();if(check?.payload!==payload)throw Error('Не удалось подтвердить защищённую запись');
   }else if(!writeMeta(next))warning='Хранилище браузера недоступно: подключения только на время сеанса.';
   current=next;return clone(current);
  }
  async function load(){
   if(loaded)return clone(current);
   const raw=read(LEGACY),old=legacyProfile(raw,defaults),meta=read(META);
   if(native){
    if(!plugin)throw Error('Защищённое Android-хранилище недоступно');
    const response=await plugin.load();if(!response||typeof response.payload!=='string')throw Error('Ответ хранилища не распознан');
    let v=response.payload?vault(JSON.parse(response.payload),defaults):meta?vault(JSON.parse(meta),defaults):old?{schema:1,active:old.id,profiles:[old]}:defaultVault(defaults);
    if(old){
     // If metadata was created earlier without the key, restore it for the matching profile.
     const match=v.profiles.find(p=>p.provider===old.provider&&p.endpoint===old.endpoint&&!p.apiKey&&p.model===old.model);
     if(match)match.apiKey=old.apiKey;
     v=mergeLegacy(v,old);
    }
    if(!response.payload||JSON.stringify(v)!==response.payload)await persist(v);else current=v;
    if(raw&&!remove(LEGACY))warning='Ключ перенесён, но старое хранилище не удалось очистить.';
    if(meta&&!remove(META))warning='Защищённая запись сохранена; старые метаданные не удалены.';
   }else{
    let v=meta?vault(JSON.parse(meta),defaults):old?{schema:1,active:old.id,profiles:[old]}:defaultVault(defaults);
    if(old){const match=v.profiles.find(p=>p.provider===old.provider&&p.endpoint===old.endpoint&&!p.apiKey&&p.model===old.model);if(match)match.apiKey=old.apiKey;v=mergeLegacy(v,old);}
    // Keys live only in memory in the browser; metadata may be retained.
    current=v;const ok=writeMeta(v);
    warning='Браузер: API-ключи не сохраняются между запусками.';
    if(!ok)warning='Браузер: подключения и ключи только на время сеанса.';
    if(raw&&ok&&!remove(LEGACY))warning+=' Старый ключ не удалось удалить.';
   }
   loaded=true;return clone(current);
  }
  function save(v){const snapshot=clone(v);const run=queue.then(()=>{if(!loaded)throw Error('Хранилище ещё не открыто');return persist(snapshot);});queue=run.catch(()=>{});return run;}
  return {load,save,warning:()=>warning,mode:()=>native?'android':'session'};
 }
 function upsert(v,p,defaults={}){const x=clone(v),next=profile(p,defaults),i=x.profiles.findIndex(z=>z.id===next.id);if(i<0){if(x.profiles.length>=MAX)throw Error('Максимум '+MAX+' подключений');x.profiles.push(next);}else x.profiles[i]=next;x.active=next.id;return vault(x,defaults);}
 function select(v,id){const x=clone(v);if(!x.profiles.some(p=>p.id===id))throw Error('Подключение не найдено');x.active=id;return x;}
 function drop(v,id,defaults){const x=clone(v);x.profiles=x.profiles.filter(p=>p.id!==id);if(!x.profiles.length)return defaultVault(defaults);if(x.active===id)x.active=x.profiles[0].id;return x;}
 return {create,endpoint,providerForEndpoint,identity,profile,vault,redact,defaultVault,upsert,select,drop,DEFAULTS,MAX,LEGACY,META};
});

