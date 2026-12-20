'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const A=require('../www/bridge/android-cad.js'),B=require('../www/bridge/drawing-cad.js'),CAD=require('../www/cad/sheet-core.js');
const photo='data:image/jpeg;base64,YQ==';
const command=A.command;
const skobaSpec={thickness:6,k:.4,straights:[25,25,58,30],bends:[{radius:12,angle:90,dir:1},{radius:12,angle:90,dir:-1},{radius:12,angle:90,dir:-1}]};
function skobaBlank(){
 const {length:L,zones}=CAD.schedule(skobaSpec);
 const step=zones[3].start+zones[3].ba*.5,slotEnd=47,r=7;
 const slotArc=Array.from({length:17},(_,i)=>{const a=-Math.PI/2+Math.PI*i/16;return {u:slotEnd+r*Math.cos(a),v:27.5+r*Math.sin(a)};});
 const outer=[{u:0,v:10},...CAD.arc(step-6,4,6,90,-90),{u:step,v:0},{u:L,v:0},{u:L,v:55},{u:step,v:55},...CAD.arc(step-6,51,6,0,-90),{u:0,v:45},{u:0,v:34.5},...slotArc.slice().reverse(),{u:0,v:20.5}];
 return {outer,holes:[CAD.circle(zones[4].start+15,27.5,6),CAD.circle(zones[4].start+40,27.5,6)]};
}
const raw=async(extra={})=>{
 const digest=await B.hashOriginal(photo),blank=skobaBlank();
 const fields=['material','thickness',...skobaSpec.straights.map((_,i)=>'straight.'+i),...skobaSpec.bends.flatMap((_,i)=>['radius','angle','dir'].map(k=>'bend.'+i+'.'+k)),'blank.outer','blank.holes.0','blank.holes.1'];
 return JSON.stringify({
 schema:'slesar.sheet-candidate/1',photoSha256:digest,sectionId:null,material:'steel',thickness:6,
 straights:skobaSpec.straights,bends:skobaSpec.bends,
 blank:{outer:[{op:'M',u:blank.outer[0].u,v:blank.outer[0].v},...blank.outer.slice(1).map(p=>({op:'L',u:p.u,v:p.v})),{op:'Z'}],
 holes:blank.holes.map((_,i)=>({kind:'circle',u:CAD.schedule(skobaSpec).zones[4].start+(i?40:15),v:27.5,diameter:12}))},
 provenance:fields.map(field=>({field,kind:field==='thickness'?'estimated':'drawing',source:field==='thickness'?'synthetic title block unreadable':'synthetic Skoba integration fixture'})),
 missing:['Check thickness'],unsupported:[],...extra
 });
};
function harness(){
 const html=fs.readFileSync(require.resolve('../www/index.html'),'utf8');
 let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],pos=script.lastIndexOf('})();');
 script=script.slice(0,pos)+`globalThis.test={get state(){return state},createDefaultState,aiConfig,sendAiMessage,agentBase,cancelAiRequest,get preview(){return cadPreview},workspaceSnapshot};renderAiMessages=()=>{};renderAll=()=>{};showToast=()=>{};`+script.slice(pos);
 const ctx={console,URL,AbortController,setTimeout,clearTimeout,document:{readyState:'loading',addEventListener(){},getElementById(){return {}}},window:{addEventListener(){},localStorage:{getItem(){return null;}},TechnoDrawing:require('../www/project-drawing.js'),TechnoComposer:require('../www/composer-core.js'),SlesarAndroidCAD:A}};
 vm.createContext(ctx);vm.runInContext(script,ctx);
 const a=ctx.test;Object.assign(a.state,{aiEnabled:true,photoDataUrl:photo});Object.assign(a.aiConfig,{apiKey:'mock',model:'mock',applyMode:'auto',contextMode:'project'});
 return {ctx,a};
}
const response=content=>({ok:true,json:async()=>({choices:[{message:{content}}]})});
test('packaged sources match the tested CAD kernel and bridge',()=>{
 for(const p of ['cad/sheet-core.js','bridge/drawing-cad.js'])assert.deepEqual(fs.readFileSync(require.resolve('../'+p)),fs.readFileSync(require.resolve('../www/'+p)));
 const h=fs.readFileSync(require.resolve('../www/index.html'),'utf8');
 assert.ok(h.indexOf('src="cad/sheet-core.js"')<h.indexOf('src="bridge/drawing-cad.js"'));
 assert.ok(h.indexOf('src="bridge/drawing-cad.js"')<h.indexOf('src="bridge/android-cad.js"'));
});
test('actual app request: one provider call, original unchanged, geometry never applied even in auto mode',async()=>{
 const {ctx,a}=harness(),before=a.agentBase();let calls=0;
 ctx.fetch=async(url,o)=>{calls++;assert.match(url,/chat\/completions$/);const m=JSON.parse(o.body).messages;
 assert.equal(m.length,2);assert.match(m[0].content,/slesar.sheet-candidate\/1/);
 assert.equal(m[1].content[1].image_url.url,photo);return response(await raw());};
 assert.equal(await a.sendAiMessage(command,[]),true);
 assert.equal(calls,1);assert.equal(a.agentBase(),before);assert.equal(a.state.custom.length,0);
 assert.match(a.state.aiMessages.at(-1).text,/гибов 3.*вырезов 2/);
 assert.match(a.state.aiMessages.at(-1).text,/Check thickness/);
 assert.match(a.preview.visuals.flat,/fill-rule="evenodd"/);
 assert.match(a.preview.visuals.fold,/<svg/);
 assert.ok(!JSON.stringify(a.workspaceSnapshot(a.state)).includes('<svg'));
 assert.ok(!JSON.stringify(a.workspaceSnapshot(a.state)).includes('slesar.sheet-candidate/1'));
});
test('Gemini uses existing provider, exact bytes, no legacy chat history',async()=>{
 const {ctx,a}=harness();a.aiConfig.provider='gemini';let calls=0;
 ctx.fetch=async(url,o)=>{calls++;assert.match(url,/generativelanguage.googleapis.com/);assert.equal(o.headers['x-goog-api-key'],'mock');
 const body=JSON.parse(o.body);assert.equal(body.contents.length,1);assert.equal(body.contents[0].parts[1].inline_data.data,'YQ==');
 return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:await raw()}]}}]})};};
 assert(await a.sendAiMessage(command,[]));assert.equal(calls,1);assert(a.preview.visuals.fold);
});
test('stale project, changed image or explicit cancellation reject candidate, no retry',async()=>{
 for(const mutate of [a=>{a.state.thickness=9;},a=>{a.state.photoDataUrl='data:image/jpeg;base64,Yg==';},a=>a.cancelAiRequest()]){
  const {ctx,a}=harness();let calls=0;
  ctx.fetch=async()=>{calls++;mutate(a);return response(await raw());};
  assert.equal(await a.sendAiMessage(command,[]),false);assert.equal(calls,1);assert.equal(a.preview,null);assert.equal(a.state.custom.length,0);
 }
});
test('HTTP 503, invalid response and wrong image digest are safe failures without retry',async()=>{
 for(const reply of [async()=>({ok:false,status:503}),async()=>response('bad response'),async()=>response(await raw({photoSha256:'a'.repeat(64)}))]){
  const {ctx,a}=harness();let n=0;ctx.fetch=async()=>{n++;return reply();};
  assert.equal(await a.sendAiMessage(command,[]),false);assert.equal(n,1);assert.equal(a.preview,null);
 }
});
test('local K respects manual, uses matching calibration only and falls back per bend',()=>{
 const guess=(_m,_t,r)=>({k:r===2?.3:.4}),match=(c,p)=>c.material===p.material&&c.t===p.thickness&&c.R===p.radius;
 const project={material:'steel',kMode:'manual',kUserSet:true,kfactor:.52};
 const args={material:'steel',thickness:2,radii:[2,4]};
 assert.deepEqual(A.localResolver(project,guess,match)(args).k,[.52,.52]);
 project.kCalibration={material:'steel',t:2,R:2};
 assert.deepEqual(A.localResolver(project,guess,match)(args).k,[.52,.4]);
 assert.deepEqual(A.localResolver(project,guess,match)({...args,material:'unknown'}).k,[.3,.4]);
 assert.deepEqual(A.localResolver({...project,kMode:'auto'},guess,match)(args).k,[.3,.4]);
});
test('explicit CAD command only, chat mode or missing drawing never calls provider',async()=>{
 assert(A.isPreviewRequest(command));assert(!A.isPreviewRequest('Построй проект по чертежу.'));
 const {ctx,a}=harness();ctx.fetch=()=>assert.fail('unexpected request');
 a.aiConfig.contextMode='chat';assert.equal(await a.sendAiMessage(command,[]),false);
 a.aiConfig.contextMode='project';a.state.photoDataUrl='';assert.equal(await a.sendAiMessage(command,[]),false);
});
