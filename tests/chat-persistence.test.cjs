const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],pos=script.lastIndexOf('})();');
script=script.slice(0,pos)+`globalThis.test={get state(){return state},set state(v){state=v},createDefaultState,restoreWorkspace,persistWorkspace,workspaceSnapshot,loadProjects,restoreProject,PROJ_KEY,WORKSPACE_KEY};showToast=m=>globalThis.warning=m;`+script.slice(pos);
const storage=new Map();
function boot(){
 const ctx={URL,console,document:{readyState:'loading',addEventListener(){},getElementById(){return {}}},window:{addEventListener(){},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},TechnoDrawing:require('../www/project-drawing.js')}};
 vm.createContext(ctx);vm.runInContext(script,ctx);return ctx;
}
const plain=x=>JSON.parse(JSON.stringify(x));
let c=boot(),a=c.test;
a.state.aiDraft='Черновик';a.state.photoDataUrl='data:image/jpeg;base64,AAAA';a.state.aiMessages=[{role:'user',text:'Вопрос'},{role:'assistant',text:'Ответ'}];
assert(a.persistWorkspace(true));
c=boot();a=c.test;a.state=a.restoreWorkspace();
assert.equal(a.state.aiDraft,'Черновик');assert.equal(a.state.photoDataUrl,'data:image/jpeg;base64,AAAA');assert.equal(a.state.aiMessages[1].text,'Ответ');
a.state.aiMessages.push({role:'assistant',text:'Ожидание',pending:true});
assert(a.persistWorkspace(true));c=boot();a=c.test;a.state=a.restoreWorkspace();assert.equal(a.state.aiMessages.length,3);assert(!a.state.aiMessages.some(m=>m.pending));assert(a.state.aiMessages[2].failed);
const defaults=plain(a.createDefaultState());defaults.projectId='one';defaults.thickness=7;
const other={...defaults,projectId:'two',aiMessages:[{role:'user',text:'Чат второго'}]};
storage.set(a.PROJ_KEY,JSON.stringify([{id:'one',state:defaults},{id:'two',state:other}]));
a.state.projectId='one';a.state.thickness=2;a.state.sheetCadDocument={schema:'slesar.sheet-cad-document/1',summary:{bendCount:3},prepared:{blank:{length:120,width:40}}};assert(a.persistWorkspace(true));
let list=a.loadProjects();assert.equal(list[0].state.thickness,7);assert.equal(list[0].state.aiMessages[0].text,'Вопрос');assert.equal(list[1].state.aiMessages[0].text,'Чат второго');assert.deepEqual(plain(list[0].state.sheetCadDocument),plain(a.state.sheetCadDocument));assert.deepEqual(plain(a.restoreProject(list[0].state).sheetCadDocument),plain(a.state.sheetCadDocument));
a.state.aiMessages=[];assert(a.persistWorkspace(true));assert.equal(a.loadProjects()[0].state.aiMessages.length,0);
a.state.undoSnapshot='temporary';assert(!Object.hasOwn(a.workspaceSnapshot(a.state),'undoSnapshot'));
c.window.localStorage.setItem=()=>{throw Error('quota')};assert.equal(a.persistWorkspace(true),false);assert.match(c.warning,/Не удалось сохранить историю/);
assert(html.includes("window.addEventListener('pagehide',()=>persistWorkspace(true))"));
assert(html.includes("state=restoreWorkspace()||state;"));
assert(html.includes("if(composer)composer.resetProject(state.aiDraft);"));
console.log('PASS: restart, draft and drawing, interrupted request, per-project chat isolation, clearing, storage failure and lifecycle wiring');
