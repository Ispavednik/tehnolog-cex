const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],end=script.lastIndexOf('})();');
script=script.slice(0,end)+`globalThis.test={get state(){return state},aiConfig,AGENT_ACTIONS,validateAgentArgs,evaluateAgentActions,applyAgentActions,agentBase,agentPreview,agentReadOnly,snapshotForUndo,computeCurrentProject,sendAiMessage,cancelAiRequest};renderAiMessages=()=>{};syncInputsFromState=()=>{};renderAll=()=>{};renderProjectsModal=()=>{};showToast=()=>{};`+script.slice(end);
const objects=new Map(),storage=new Map(),ctx={console,URL,AbortController,setTimeout,clearTimeout,document:{readyState:'loading',addEventListener(){},getElementById(id){if(!objects.has(id))objects.set(id,{});return objects.get(id);}},window:{addEventListener(){},TechnoDrawing:{key:s=>'key:'+s},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}}};
vm.createContext(ctx);vm.runInContext(script,ctx);const a=ctx.test,t=(tool,args={})=>({tool,args});
assert.ok(Object.keys(a.AGENT_ACTIONS).length>=20);
assert.equal(a.evaluateAgentActions([t('inspect_project')]).error,'Недопустимый пакет команд');
a.state.aiEnabled=true;
const initial=a.snapshotForUndo(),base=a.agentBase();
const actions=[t('set_profile',{profile:'U'}),t('set_material',{material:'stainless',kMode:'auto'}),t('set_dimensions',{segments:[40,80,40]}),t('set_marking',{mode:'chain',edge:'right'}),t('set_bend_order',{order:[2,1]}),t('set_fold',{percent:40}),t('set_machine',{v:16}),t('set_machine_pose',{stage:2,percent:50}),t('inspect_project'),t('get_marking'),t('scan_machine'),t('get_operation_card')];
const r=a.evaluateAgentActions(actions);assert.ifError(r.error);assert.equal(a.snapshotForUndo(),initial);assert.equal(a.agentBase(),base);assert.equal(a.state.agentJournal.length,0);assert.equal(r.results.length,4);assert.ok(r.results[0].text.includes('Развёртка'));assert.ok(r.results[2].text.includes('положений'));assert.ok(r.results[3].text.includes('Гиб'));
const result=a.applyAgentActions(actions,false,base);assert.equal(result.count,actions.length);assert.equal(a.state.profile,'U');assert.equal(a.state.material,'stainless');assert.equal(a.state.flatMarkEdge,'right');assert.equal(a.state.foldPct,40);assert.equal(a.state.machineStage,1);assert.equal(a.state.machineProgress,50);assert.equal(a.state.undoSnapshot,initial);assert.equal(a.state.undoBase,a.agentBase());assert.equal(a.state.agentJournal.length,1);
const current=a.snapshotForUndo();
for(const bad of [[t('run_machine')],[t('set_machine',{v:9999})],[t('set_bend_order',{order:[1,1]})],[t('set_dimensions',{segments:[10,20]})],[t('set_dimensions',{box:{L:50}})],[t('set_sheet_params',{thickness:99999})],[t('set_marking',{edge:'middle'})],[t('get_marking'),t('set_fold',{percent:10})],[t('scan_machine'),t('scan_machine'),t('scan_machine')],[t('constructor')],[t('set_sheet_params',JSON.parse('{"__proto__":{}}'))],[t('set_custom_bends',{items:[{len:30,angle:90,dir:1},{len:30,angle:90,dir:1}]})]]){
  assert.ok(a.evaluateAgentActions(bad).error,JSON.stringify(bad));assert.equal(a.snapshotForUndo(),current);
}
assert.equal(a.applyAgentActions([t('set_fold',{percent:0})],false,base),0);
a.aiConfig.applyMode='analysis';assert.ok(a.evaluateAgentActions([t('set_fold',{percent:0})]).error);assert.equal(a.agentReadOnly([t('get_marking')]),true);assert.ifError(a.evaluateAgentActions([t('get_marking')]).error);
assert.equal(a.applyAgentActions([t('get_marking')],false,a.agentBase()).changed,false);assert.equal(a.state.undoSnapshot,initial);
a.aiConfig.applyMode='confirm';const msg={base:a.agentBase(),actions:[t('set_fold',{percent:60})]};assert.ifError(a.agentPreview(msg).error);a.state.photoDataUrl='new-photo';assert.ok(a.agentPreview(msg).error);assert.notEqual(a.state.undoBase,a.agentBase());
const prep=a.evaluateAgentActions([t('prepare_save')]);assert.ifError(prep.error);assert.equal(objects.has('projects-modal'),false);assert.equal(a.applyAgentActions([t('prepare_save')],false,a.agentBase()).changed,false);assert.equal(objects.get('projects-modal').hidden,false);
console.log('PASS: agent registry, atomic preview, commit/undo snapshot, permission modes, stale drawing and project, scan results, invalid and injected commands, explicit save dialog');

(async()=>{
  ctx.window.TechnoDrawing=require('../www/project-drawing.js');
  ctx.window.TechnoComposer=require('../www/composer-core.js');
  a.state.photoDataUrl='';a.state.aiMessages=[];a.aiConfig.apiKey='test-key';a.aiConfig.model='test-model';a.aiConfig.applyMode='auto';
  let calls=0;ctx.fetch=(_url,{signal})=>{calls++;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'})),{once:true}));};
  const before=a.snapshotForUndo(),pending=a.sendAiMessage('Смени профиль',[]);
  assert.equal(calls,1);a.cancelAiRequest();assert.equal(await pending,false);assert.equal(a.snapshotForUndo(),before);
  assert.equal(a.state.aiMessages.some(m=>m.pending),false);assert.match(a.state.aiMessages.at(-1).text,/запрос остановлен/);
  console.log('PASS: cancellation aborts mock HTTP and leaves project intact');
  const reply=actions=>({ok:true,json:async()=>({choices:[{message:{content:'Test\n'+String.fromCharCode(96,96,96)+'json\n'+JSON.stringify({actions})+'\n'+String.fromCharCode(96,96,96)}}]})});
  a.state.aiMessages=[];a.aiConfig.followUp=false;calls=0;
  ctx.fetch=async()=>{calls++;return reply([t('inspect_project')]);};
  assert.equal(await a.sendAiMessage('Проверь',[]),true);assert.equal(calls,1);
  a.state.aiMessages=[];a.aiConfig.followUp=true;calls=0;const fullBefore=a.snapshotForUndo();let secondBody;
  ctx.fetch=async(_url,o)=>{calls++;if(calls===1)return reply([t('set_sheet_params',{width:120}),t('inspect_project')]);secondBody=JSON.parse(o.body);return reply([t('set_fold',{percent:75}),t('inspect_project')]);};
  assert.equal(await a.sendAiMessage('Измени и проверь',[]),true);assert.equal(calls,2);assert.equal(a.state.partWidth,120);assert.equal(a.state.foldPct,75);
  assert.equal(a.state.undoSnapshot,fullBefore);assert.equal(a.state.undoBase,a.agentBase());
  assert.equal(secondBody.messages.length,2);assert.match(secondBody.messages[1].content,/Результаты локальных команд/);assert.match(secondBody.messages[1].content,/Развёртка/);
  a.state.aiMessages=[];calls=0;
  ctx.fetch=async()=>{calls++;if(calls===1)return reply([t('inspect_project')]);a.state.partWidth=121;return reply([t('set_fold',{percent:0})]);};
  assert.equal(await a.sendAiMessage('Проверь',[]),true);assert.equal(calls,2);assert.equal(a.state.foldPct,75);assert.match(a.state.aiMessages.at(-1).text,/Первый результат сохранён/);
  a.state.aiMessages=[];calls=0;a.aiConfig.applyMode='confirm';
  ctx.fetch=async()=>{calls++;return reply([t('set_fold',{percent:20})]);};
  assert.equal(await a.sendAiMessage('Измени',[]),true);assert.equal(calls,1);assert.equal(a.state.foldPct,75);assert.ok(a.state.aiMessages.at(-1).actions);
  console.log('PASS: opt-in two-step feedback, no extra call in default/confirm, combined undo, stale second response rejected');

})().catch(e=>{console.error(e);process.exitCode=1;});
