const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],pos=script.lastIndexOf('})();');
script=script.slice(0,pos)+`globalThis.test={get state(){return state},set state(v){state=v},createDefaultState,aiConfig,sendAiMessage,computeCurrentProject,validateAgentArgs,normalizeAgentAction,extractActionsFromText,agentBase,applyAgentActions,agentPreview,agentHistoryMessage,agentContract,prepareDrawingBuild,effectiveK,suggestedK};renderAiMessages=()=>{};renderAll=()=>{};syncInputsFromState=()=>{};showToast=()=>{};persistDrawingMemory=()=>{};`+script.slice(pos);
const elements=new Map(),ctx={console,URL,AbortController,setTimeout,clearTimeout,document:{readyState:'loading',addEventListener(){},getElementById(id){if(!elements.has(id))elements.set(id,{});return elements.get(id)}},window:{addEventListener(){},localStorage:{getItem(){return null;}},TechnoDrawing:require('../www/project-drawing.js'),TechnoComposer:require('../www/composer-core.js')}};
vm.createContext(ctx);vm.runInContext(script,ctx);
const a=ctx.test,t=(tool,args={})=>({tool,args}),fence=String.fromCharCode(96,96,96),packet=[t('set_profile',{profile:'box'}),t('set_dimensions',{box:{L:153,W:150,H:10}}),t('inspect_project')];
const D=ctx.window.TechnoDrawing;
const photo='data:image/jpeg;base64,YQ==';
const p=(value,source)=>({value,source});
// Synthetic, fully specified drawing transcription. Not an OCR test.
const review={schema:3,document:'TEST-001 mm',titleBlock:'Sheet 1,5 steel',notesStatus:'complete',
 notes:['1. General tolerances','2. Deburr','3. Finish','4. R 2','5. Marking','6. No burrs'],
 parameters:{thickness:p(1.5,'title block'),radius:p(2,'note 4'),material:p('steel','title block'),dimMode:p('inner','extension lines on inner surfaces'),width:p(496,'main view transverse width')},
 geometry:'Five legs, four alternating bends. Inner dimensions converted from mixed bases.',missing:[],unsupported:[]};
const memory=r=>({photoKey:D.key(photo),text:JSON.stringify(r)});
const j=x=>JSON.parse(JSON.stringify(x));
const items=[{len:12,angle:90,dir:1},{len:398,angle:90,dir:-1},{len:25,angle:90,dir:1},{len:21.5,angle:90,dir:-1},{len:16.5,angle:0,dir:1}];
const commands=[t('set_profile',{profile:'CUSTOM'}),t('set_sheet_params',{thickness:1.5,radius:2,dimMode:'inner',kfactor:.77,width:496}),t('set_material',{material:'steel',kMode:'manual'}),t('set_custom_bends',{items}),t('inspect_project')];
assert.equal(D.reviewFor(memory(review)).notes.length,6);
assert.equal(D.reviewFor({text:fence+'json\n'+JSON.stringify(review)+'\n'+fence}).notes.length,6);
assert(D.displayMemory(memory(review)).includes('note 4'));
assert.equal(D.reviewFor({text:'old memory'}),null);
assert.equal(D.reviewFor(memory({...review,notes:[]})),null);
assert.equal(D.reviewFor(memory({...review,parameters:{...review.parameters,dimMode:p('mixed','unconverted')}})),null);
assert(D.plan({photoDataUrl:photo,drawingMemory:memory(review)},'Построй проект по чертежу.').photo);
assert(!D.plan({photoDataUrl:photo,drawingMemory:memory(review)},'Что на чертеже?').photo);
assert(D.instructions(D.plan({photoDataUrl:photo},'Построй проект по чертежу.')).includes('FIRST read the title block'));
function reset(){a.state=a.createDefaultState();a.state.aiEnabled=true;a.state.photoDataUrl=photo;Object.assign(a.aiConfig,{apiKey:'mock',model:'mock',applyMode:'auto',contextMode:'project',followUp:false});}
reset();assert.equal(a.state.kMode,'auto');
let result=a.prepareDrawingBuild(commands,review,a.state);
assert.ifError(result.error);assert.equal(result.actions[0].args.kMode,'auto');assert(!result.actions.some(x=>x.args.kfactor));
a.state.kMode='manual';a.state.kfactor=.43;a.state.kUserSet=true;
assert.equal(a.prepareDrawingBuild(commands,review,a.state).actions[0].args.kMode,'manual');
a.state.kCalibration={material:'steel',t:2,R:2,k:.43};
assert.equal(a.prepareDrawingBuild(commands,review,a.state).actions[0].args.kMode,'auto');
assert(a.prepareDrawingBuild(commands,null,a.state).uncertainty.missing.length);
assert(a.prepareDrawingBuild(commands,{...review,missing:['unreadable note 4']},a.state).uncertainty.missing.length);
assert(a.prepareDrawingBuild(commands,{...review,unsupported:['corner notch']},a.state).uncertainty.unsupported.length);
assert(a.prepareDrawingBuild(commands,{...review,parameters:{...review.parameters,dimMode:p(null,'unreadable')}},a.state).uncertainty.estimates.length);
assert(a.prepareDrawingBuild([...commands,t('set_sheet_params',{radius:10})],review,a.state).error);
const noReview=(actions=commands)=>({ok:true,status:200,json:async()=>({choices:[{message:{content:'Профиль определён.\n'+fence+'json\n'+JSON.stringify({actions})+'\n'+fence}}]})});
const reply=(r,actions=commands)=>({ok:true,status:200,json:async()=>({choices:[{message:{content:'Review\n<drawing_memory>'+JSON.stringify(r)+'</drawing_memory>\n'+fence+'json\n'+JSON.stringify({actions})+'\n'+fence}}]})});
(async()=>{
 reset();let body;ctx.fetch=async(_u,o)=>{body=JSON.parse(o.body);return reply(review)};
 assert(await a.sendAiMessage('Построй проект по чертежу.',[]));
 assert.equal(a.state.thickness,1.5);assert.equal(a.state.radius,2);assert.equal(a.state.dimMode,'inner');assert.equal(a.state.partWidth,496);assert.equal(a.state.kMode,'auto');assert.equal(a.effectiveK(a.state),a.suggestedK('steel',1.5,2).k);assert.equal(a.state.custom.length,5);assert.equal(a.computeCurrentProject().bendCount,4);assert.equal(a.state.cadMode,'3d');assert.match(a.state.aiMessages.at(-1).executionStatus,/Применено приложением/);assert(JSON.stringify(body).includes(photo));
 reset();ctx.fetch=async()=>noReview();assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.state.custom.length,5);assert(a.state.drawingUncertainty.missing.length);assert.match(a.state.aiMessages.at(-1).executionStatus,/Применено приложением/);assert.equal(a.state.thickness,1.5);
 reset();ctx.fetch=async()=>reply({schema:99,invalid:true});assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.state.custom.length,5);assert(a.state.drawingUncertainty.estimates.length);
 reset();ctx.fetch=async()=>noReview([t('set_profile',{profile:'CUSTOM'})]);assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.state.custom.length,0);
 reset();a.state.kMode='manual';a.state.kUserSet=true;a.state.kfactor=.43;assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.effectiveK(a.state),.43);
 reset();ctx.fetch=async()=>reply({...review,unsupported:['unsupported feature']});assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.state.custom.length,5);assert.match(a.state.aiMessages.at(-1).executionStatus,/Предварительная геометрия/);assert.equal(a.state.drawingUncertainty.unsupported[0],'unsupported feature');assert.match(a.state.aiMessages.at(-1).text,/unsupported feature/);
 ctx.fetch=async()=>reply(review);assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.state.drawingUncertainty,null);
 reset();ctx.fetch=async()=>reply({...review,estimates:['Leg A: 12 mm estimated'],missing:['verify A']});assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.state.custom.length,5);assert.equal(a.state.drawingUncertainty.estimates[0],'Leg A: 12 mm estimated');
 // Regression: a one-bend action packet contradicts a complete three-bend visual trace.
 const traceItems=[{len:40,angle:90,dir:1},{len:45,angle:90,dir:-1},{len:92,angle:90,dir:-1},{len:55,angle:0,dir:1}];
 const traceReview={...review,parameters:{thickness:p(6,'section'),radius:p(12,'section'),material:p('steel','title'),dimMode:p('outer','edge references'),width:p(55,'end view')},observedBends:3,linearTrace:{view:'section',items:traceItems}};
 const wrong=[t('set_profile',{profile:'CUSTOM'}),t('set_sheet_params',{thickness:6,radius:12,width:55,dimMode:'outer'}),t('set_custom_bends',{items:[{len:80,angle:90,dir:1},{len:55,angle:0,dir:1}]}),t('inspect_project')];
 reset();ctx.fetch=async()=>reply(traceReview,wrong);assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.state.custom.length,4);assert.equal(a.computeCurrentProject().bendCount,3);assert.equal(a.state.thickness,6);assert.match(a.state.aiMessages.at(-1).text,/Команды контура исправлены/);assert(a.state.drawingUncertainty);
 reset();ctx.fetch=async()=>reply({...traceReview,linearTrace:null},wrong);assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.computeCurrentProject().bendCount,1);assert(a.state.drawingUncertainty.missing.some(x=>x.includes('Число гибов не совпало')));
 // A provider rejecting extra image regions must retry the original, never resize it.
 reset();const originalDetails=D.detailImages;D.detailImages=async()=>[{kind:'image',name:'tile.png',dataUrl:'data:image/png;base64,YQ=='}];let requests=[];ctx.fetch=async(_u,o)=>{requests.push(JSON.parse(o.body));return requests.length===1?{ok:false,status:400}:reply(review)};assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(requests.length,2);assert(JSON.stringify(requests[0]).includes('data:image/png;base64,YQ=='));assert(JSON.stringify(requests[1]).includes(photo));assert(!JSON.stringify(requests[1]).includes('data:image/png;base64,YQ=='));D.detailImages=originalDetails;
  reset();ctx.fetch=async()=>reply(review,[t('set_sheet_params',{thickness:1.5})]);assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.state.thickness,2);
 reset();a.aiConfig.applyMode='confirm';ctx.fetch=async()=>reply({...review,estimates:['Leg A: 12 mm estimated']});assert(await a.sendAiMessage('Построй проект по чертежу.',[]));assert.equal(a.state.custom.length,0);const pending=a.state.aiMessages.at(-1);assert(a.applyAgentActions(pending.actions,false,pending.base,pending.drawingUncertainty));assert.equal(a.state.custom.length,5);assert(a.state.drawingUncertainty.estimates.length);
 reset();ctx.fetch=async()=>reply(review);assert(await a.sendAiMessage('Перечитай чертёж проекта.',[]));assert.equal(a.state.custom.length,0);assert.equal(D.reviewFor(a.state.drawingMemory).notes.length,6);
 console.log('PASS: v3 structured evidence, automatic K, preserved manual K, inner reference, four bends, provisional build and exact rebuild and read-only reread');
})().catch(e=>{console.error(e);process.exitCode=1});
