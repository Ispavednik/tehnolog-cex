const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let s=html.match(/<script>([\s\S]*?)<\/script>/)[1],pos=s.lastIndexOf('})();');
s=s.slice(0,pos)+'globalThis.test={get state(){return state},set state(v){state=v},computeTolerance,HOLE_FUNDS,SHAFT_FUNDS,ISO_BANDS,IT_TABLE,TAP_TABLES,renderTaps,computeCurrentProject,setDimensionMode,flatMarkData,restoreProject,createDefaultState,saveProjects,loadProjects};'+s.slice(pos);
const storage=new Map(),nodes=new Map(),element=id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);};
const ctx={document:{readyState:'loading',addEventListener(){},getElementById:element},window:{addEventListener(){},localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},TechnoDrawing:require('../www/project-drawing.js')},console};
vm.createContext(ctx);vm.runInContext(s,ctx);const a=ctx.test;
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-7, x+' != '+y);
const json=v=>JSON.parse(JSON.stringify(v));
let count=0;
for(const [i,band] of a.ISO_BANDS.entries())for(const d of [(band[0]+band[1])/2,band[1]])for(const h of Object.keys(a.HOLE_FUNDS))for(const k of Object.keys(a.SHAFT_FUNDS)){
 const f=a.computeTolerance(d,h,k);assert.deepEqual(json(f.band),json(band));close(f.ES-f.EI,a.IT_TABLE[a.HOLE_FUNDS[h].g][i]);close(f.es-f.ei,a.IT_TABLE[a.SHAFT_FUNDS[k].g][i]);assert(f.sMax>=f.sMin);assert.equal(f.fitType,f.sMin>=0?'С зазором':f.sMax<=0?'С натягом':'Переходная');count++;
}
const f=a.computeTolerance(25,'H7','g6');assert.deepEqual([f.EI,f.ES,f.ei,f.es,f.sMin,f.sMax],[0,21,-20,-7,7,41]);
assert.equal(a.computeTolerance(25,'H7','p6').fitType,'С натягом');
assert.equal(a.computeTolerance(25,'H7','k6').fitType,'Переходная');
for(const [tab,expected] of [['metric','M10'],['fine','M10×1.0'],['bsp','G 1/2']]){
 a.state.tapTab=tab;a.state.tapQuery=expected;a.renderTaps();assert(element('tap-tbody').innerHTML.includes(expected));
 a.state.tapQuery='not a thread';a.renderTaps();assert.match(element('tap-tbody').innerHTML,/Ничего не найдено/);
}
for(const [name,rows] of Object.entries(a.TAP_TABLES)){assert(rows.length>0,name);for(const row of rows){assert.equal(row.length,4);assert(Number(row[2])>0);}}
a.state=a.createDefaultState();a.state.profile='L';a.state.segments.L=[40,60];a.state.kMode='manual';a.state.kfactor=.4;a.state.kUserSet=true;
const ref=a.computeCurrentProject();close(ref.flatLength,40+60-2*(2.5+2)+Math.PI/2*(2.5+.4*2));
close(ref.bendLines[0],40-(2.5+2)+Math.PI/4*(2.5+.4*2));assert(ref.valid);
for(const profile of ['L','U','C','G','S','OMEGA','BOX','CYL','CONE']){
 a.state=a.createDefaultState();a.state.profile=profile;const start=a.computeCurrentProject();assert(start.valid,profile);
 a.setDimensionMode(a.state,'inner');const inner=a.computeCurrentProject();assert(inner.valid,profile);close(inner.flatLength,start.flatLength);
 a.setDimensionMode(a.state,'outer');const outer=a.computeCurrentProject();close(outer.flatLength,start.flatLength);
 if(outer.kind==='linear'){for(const edge of ['left','right']){const marks=a.flatMarkData(outer,edge);close(marks.reduce((sum,m)=>sum+m.chain,0),outer.flatLength);assert(marks.every(m=>m.chain>=0));}}
}
const old={...json(a.createDefaultState()),profile:'L',segments:{L:[40,60]},dimMode:'tangent',cadMode:'2.5d',material:'copper',kfactor:.42,photoDataUrl:'',aiDraft:'draft',aiMessages:[{role:'user',text:'saved'},{pending:true}],undoSnapshot:{bad:true}};
delete old.kMode;delete old.manualK;
const restored=a.restoreProject(old);assert.equal(restored.cadMode,'3d');assert.equal(restored.dimMode,'outer');assert.equal(restored.material,'steel');assert.equal(restored.kMode,'manual');assert.equal(restored.manualK,.42);assert.equal(restored.aiDraft,'draft');assert.equal(restored.aiMessages.length,1);assert.equal(restored.undoSnapshot,null);
const entry={id:'old-1',name:'Old',date:'18.12.2026',state:restored};assert(a.saveProjects([entry]));assert.deepEqual(json(a.loadProjects()),json([entry]));
assert.equal(element('projects-count').textContent,'1');assert(!JSON.stringify(a.loadProjects()).includes('apiKey'));
console.log('PASS: '+count+' tolerance-band/fit regressions, tap search and tables, nine profile dimension invariants, bend marking, legacy project migration/storage');
