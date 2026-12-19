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
})().catch(e=>{console.error(e);process.exitCode=1;});
