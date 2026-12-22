'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const Runtime=require('../www/drawing-cad-runtime.js');
const Bridge=require('../bridge/drawing-cad.js');
const original='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/2ioAAAAASUVORK5CYII=';
function candidate(hash){
 const P=(op,u,v)=>({op,u,v}),end={zone:2,at:'end',offset:0};
 const fields=['material','thickness','straight.0','straight.1','bend.0.radius','bend.0.angle','bend.0.dir','blank.outer'];
 return {schema:'slesar.sheet-candidate/1',photoSha256:hash,sectionId:null,material:'steel',thickness:2,straights:[20,20],
 bends:[{radius:2,angle:90,dir:1}],blank:{outer:[P('M',0,0),P('L',end,0),P('L',end,30),P('L',0,30),{op:'Z'}],holes:[]},
 provenance:fields.map(field=>({field,kind:'drawing',source:'test'})),missing:[],unsupported:[]};
}
test('draft is isolated, uses one provider call and does not mutate project',async()=>{
 const state={projectId:'p1',photoDataUrl:original,profile:'CUSTOM'};
 const before=JSON.stringify(state);let calls=0,ks=0;
 const draft=await Runtime.createDraft({state,complete:async()=>{calls++;return JSON.stringify(candidate(await Bridge.hashOriginal(original)));},
 resolveK:async({angles})=>{ks++;assert.deepEqual(angles,[90]);return {k:.4,kSource:'local calibration'};}});
 assert.equal(calls,1);assert.equal(ks,1);assert.equal(draft.summary.bendCount,1);
 assert.equal(draft.canAutoApply,false);assert.equal(JSON.stringify(state),before);
 assert.equal(await Runtime.isFresh(state,draft),true);
});
test('draft becomes stale if the saved CAD document changes while AI is working',async()=>{
 const state={projectId:'p1',photoDataUrl:original,sheetCadDocument:null};
 const draft=await Runtime.createDraft({state,complete:async()=>JSON.stringify(candidate(await Bridge.hashOriginal(original))),
  resolveK:async()=>({k:.4,kSource:'local'})});
 assert.equal(await Runtime.isFresh(state,draft),true);
 state.sheetCadDocument={schema:'slesar.sheet-cad-document/1',summary:{bendCount:2}};
 assert.equal(await Runtime.isFresh(state,draft),false);
 await assert.rejects(Runtime.applyDraft({state,draft,confirmed:true}),/изменился/);
});
test('application requires explicit confirmation and fresh image/project',async()=>{
 const state={projectId:'p1',photoDataUrl:original};
 const draft=await Runtime.createDraft({state,complete:async()=>JSON.stringify(candidate(await Bridge.hashOriginal(original))),
 resolveK:async()=>({k:.4,kSource:'local calibration'})});
 await assert.rejects(Runtime.applyDraft({state,draft}),/явное подтверждение/);
 await assert.rejects(Runtime.applyDraft({state:{...state,projectId:'p2'},draft,confirmed:true}),/изменился/);
 await assert.rejects(Runtime.applyDraft({state:{...state,thickness:3},draft,confirmed:true}),/изменился/);
 const applied=await Runtime.applyDraft({state,draft,confirmed:true});
 assert.equal(applied.sheetCadDocument.schema,'slesar.sheet-cad-document/1');
 assert.equal(applied.sheetCadDocument.manufacturingVerified,false);
 assert.equal(state.sheetCadDocument,undefined);
 assert.equal(applied.thickness,2);
 assert.equal(applied.partWidth,30);
 assert.equal(Runtime.projectGeometry(applied.sheetCadDocument).flatLength,applied.sheetCadDocument.prepared.blank.length);
 assert.match(Runtime.sectionSvg(applied.sheetCadDocument.prepared),/Сечение/);
 assert.match(Runtime.flatSvg(applied.sheetCadDocument.prepared),/fill-rule="evenodd"/);
});
test('conflicted candidate cannot be applied',async()=>{
 const state={projectId:'p1',photoDataUrl:original},hash=await Bridge.hashOriginal(original);
 const evidence={schema:'slesar.drawing-evidence/1',image:{sha256:hash},regions:[{id:'s',role:'section',bbox:[0,0,10,10],section_trace:{status:'candidate_open_chain',candidate_bends:2,turns_in_image:['clockwise_in_image','counterclockwise_in_image']}}]};
 const c=candidate(hash);c.sectionId='s';
 const draft=await Runtime.createDraft({state,evidence,complete:async()=>JSON.stringify(c),resolveK:async()=>({k:.4,kSource:'local'})});
 assert.equal(draft.status,'preview_conflict');
 await assert.rejects(Runtime.applyDraft({state,draft,confirmed:true}),/конфликт/);
});
test('three-bend CAD preview preserves an open notch through flat and folded geometry',async()=>{
 const state={projectId:'bracket-3',photoDataUrl:original};
 const candidate3=hash=>{
  const end={zone:6,at:'end',offset:0},notchStart={zone:2,at:'start',offset:0},notchEnd={zone:2,at:'end',offset:0};
  const fields=['material','thickness','straight.0','straight.1','straight.2','straight.3',
   'bend.0.radius','bend.0.angle','bend.0.dir','bend.1.radius','bend.1.angle','bend.1.dir',
   'bend.2.radius','bend.2.angle','bend.2.dir','blank.outer'];
  return {schema:'slesar.sheet-candidate/1',photoSha256:hash,sectionId:null,material:'steel',thickness:2,
   straights:[20,30,40,20],bends:[{radius:3,angle:90,dir:1},{radius:3,angle:90,dir:-1},{radius:3,angle:90,dir:1}],
   blank:{outer:[{op:'M',u:0,v:0},{op:'L',u:end,v:0},{op:'L',u:end,v:50},
    {op:'L',u:notchEnd,v:50},{op:'L',u:notchEnd,v:38},{op:'L',u:notchStart,v:38},
    {op:'L',u:notchStart,v:50},{op:'L',u:0,v:50},{op:'Z'}],holes:[]},
   provenance:fields.map(field=>({field,kind:'drawing',source:'synthetic three-bend notch regression fixture'})),missing:[],unsupported:[]};
 };
 const draft=await Runtime.createDraft({state,complete:async()=>JSON.stringify(candidate3(await Bridge.hashOriginal(original))),
  resolveK:async({angles})=>{assert.deepEqual(angles,[90,90,90]);return {k:[.4,.4,.4],kSource:'local fixture K'};}});
 assert.equal(draft.summary.bendCount,3);
 assert.equal(draft.summary.flatWidth,50);
 assert.ok(draft.prepared.blank.outer.some(p=>p.v===38),'open notch depth must survive contour compilation');
 assert.ok(draft.prepared.flat.cells.length>0);
 const mesh=Runtime.buildFoldedMesh(draft.prepared);
 assert.ok(mesh.triangles.length>0);
 assert.equal(mesh.collisionChecked,false);
});
test('round cutouts remain holes in the flat and folded CAD mesh',async()=>{
 const state={projectId:'p-hole',photoDataUrl:original};
 const c=candidate(await Bridge.hashOriginal(original));
 c.blank.holes=[{kind:'circle',u:30,v:15,diameter:6}];
 c.provenance.push({field:'blank.holes.0',kind:'drawing',source:'visible circular hole'});
 const draft=await Runtime.createDraft({state,complete:async()=>JSON.stringify(c),resolveK:async()=>({k:.4,kSource:'local'})});
 assert.equal(draft.summary.cutoutCount,1);
 assert.equal(draft.prepared.blank.holes.length,1);
 const ring=draft.prepared.blank.outer,outerArea=Math.abs(ring.reduce((sum,p,i)=>{const q=ring[(i+1)%ring.length];return sum+p.u*q.v-p.v*q.u;},0)/2);
 assert.ok(draft.prepared.blank.netArea<outerArea,'cutout must reduce net sheet area');
 assert.ok(Math.abs(draft.prepared.flat.area-draft.prepared.blank.netArea)<1e-6,'flat cells must preserve net area');
 const mesh=Runtime.buildFoldedMesh(draft.prepared);
 assert.ok(mesh.triangles.length>0);
 assert.equal(mesh.collisionChecked,false);
 const applied=await Runtime.applyDraft({state,draft,confirmed:true});
 const revised=Runtime.reviseDocument({document:applied.sheetCadDocument,edits:{k:[.42],bends:[{angle:95}]}});
 assert.equal(revised.prepared.blank.holes.length,1,'round cutout must survive manual refinement');
 assert.ok(revised.prepared.blank.netArea<outerArea,'refined model must retain its cutout');
 assert.ok(Runtime.buildFoldedMesh(revised.prepared).triangles.length>0);
});
test('manual CAD refinement regenerates geometry and preserves the source document',async()=>{
 const state={projectId:'p-edit',photoDataUrl:original};
 const draft=await Runtime.createDraft({state,complete:async()=>JSON.stringify(candidate(await Bridge.hashOriginal(original))),
  resolveK:async()=>({k:.4,kSource:'local calibration'})});
 const applied=await Runtime.applyDraft({state,draft,confirmed:true}),doc=applied.sheetCadDocument;
 const before=JSON.stringify(doc),oldLength=doc.prepared.plan.length;
 const revised=Runtime.reviseDocument({document:doc,edits:{material:'stainless',thickness:3,k:.45,bends:[{radius:3,angle:100,dir:-1}]}});
 assert.equal(JSON.stringify(doc),before,'source document must not mutate');
 assert.equal(revised.material,'stainless');
 assert.equal(revised.prepared.plan.t,3);
 assert.equal(revised.prepared.plan.zones.find(z=>z.kind==='bend').r,3);
 assert.ok(Math.abs(revised.prepared.plan.zones.find(z=>z.kind==='bend').alpha*180/Math.PI-100)<1e-8);
 assert.equal(revised.prepared.plan.zones.find(z=>z.kind==='bend').dir,-1);
 assert.equal(revised.prepared.plan.k,.45);
 assert.notEqual(revised.prepared.plan.length,oldLength,'bend allowance and flat contour must be recalculated');
 assert.equal(revised.summary.bendCount,1);
 assert.equal(revised.manualEdits.length,4);
 assert.equal(revised.manufacturingVerified,false);
 assert.ok(Runtime.buildFoldedMesh(revised.prepared).triangles.length>0);
});
test('manual CAD refinement requires an explicit K when material or thickness changes',async()=>{
 const state={projectId:'p-edit-k',photoDataUrl:original};
 const draft=await Runtime.createDraft({state,complete:async()=>JSON.stringify(candidate(await Bridge.hashOriginal(original))),
  resolveK:async()=>({k:.4,kSource:'calibration'})});
 const applied=await Runtime.applyDraft({state,draft,confirmed:true}),doc=applied.sheetCadDocument;
 assert.throws(()=>Runtime.reviseDocument({document:doc,edits:{thickness:3}}),/K-фактор/);
 assert.throws(()=>Runtime.reviseDocument({document:doc,edits:{material:'aluminum'}}),/K-фактор/);
});
test('manual CAD refinement refuses to add or remove bends without a new drawing interpretation',async()=>{
 const state={projectId:'p-edit-count',photoDataUrl:original};
 const draft=await Runtime.createDraft({state,complete:async()=>JSON.stringify(candidate(await Bridge.hashOriginal(original))),
  resolveK:async()=>({k:.4,kSource:'local'})});
 const applied=await Runtime.applyDraft({state,draft,confirmed:true}),doc=applied.sheetCadDocument;
 assert.throws(()=>Runtime.reviseDocument({document:doc,edits:{bends:[]}}),/Число гибов/);
});
test('folded mesh is generated by the same core used by the bridge',async()=>{
 const state={projectId:'p1',photoDataUrl:original};
 const draft=await Runtime.createDraft({state,complete:async()=>JSON.stringify(candidate(await Bridge.hashOriginal(original))),
 resolveK:async()=>({k:.4,kSource:'local'})});
 const mesh=Runtime.buildFoldedMesh(draft.prepared);
 assert.ok(mesh.triangles.length>0);
 assert.equal(mesh.collisionChecked,false);
});


test('provider duplicate source records cannot abort the draft or certify ambiguous dimensions',async()=>{
 const state={projectId:'provenance-duplicate',photoDataUrl:original};
 const c=candidate(await Bridge.hashOriginal(original));
 c.provenance.push({...c.provenance.find(p=>p.field==='material')});
 c.provenance.push({field:'thickness',kind:'estimated',source:'alternate reading'});
 c.provenance.push({field:'bend.0.angle',kind:'drawing',source:''});
 c.provenance.push({field:'bends.0.radius',kind:'drawing',source:'unrecognized path'});
 let calls=0;
 const draft=await Runtime.createDraft({state,complete:async()=>{calls++;return JSON.stringify(c);},resolveK:async()=>({k:.4,kSource:'local'})});
 assert.equal(calls,1);
 assert.equal(draft.summary.bendCount,1);
 assert.equal(draft.provenance.filter(p=>p.field==='material').length,1);
 assert.equal(draft.uncertainties.some(p=>p.field==='material'),false);
 assert.ok(draft.uncertainties.some(p=>p.field==='thickness'));
 assert.ok(draft.uncertainties.some(p=>p.field==='bend.0.angle'));
 assert.ok(draft.warnings.some(s=>/источник/i.test(s)));
 assert.equal(draft.provenance.some(p=>p.field==='bends.0.radius'),false);
 assert.equal(draft.canAutoApply,false);
 assert.equal(draft.manufacturingVerified,false);
 assert.equal(state.sheetCadDocument,undefined);
 assert.ok(Runtime.buildFoldedMesh(draft.prepared).triangles.length>0);
});

test('tolerant source metadata must not relax real geometry or image validation',async()=>{
 const state={photoDataUrl:original},hash=await Bridge.hashOriginal(original);
 const c=candidate(hash);c.provenance.push({...c.provenance[0]});
 c.bends[0].radius=-1;
 await assert.rejects(Runtime.createDraft({state,complete:async()=>JSON.stringify(c),resolveK:async()=>({k:.4,kSource:'local'})}),/радиус гиба 1/);
 const wrong=candidate('b'.repeat(64));wrong.provenance.push({...wrong.provenance[0]});
 await assert.rejects(Runtime.createDraft({state,complete:async()=>JSON.stringify(wrong),resolveK:async()=>({k:.4,kSource:'local'})}),/parameters/);
});

test('CAD accepts unambiguous numeric strings and passes user-supplied drawing clarifications',async()=>{
 const state={photoDataUrl:original};
 const c=candidate(await Bridge.hashOriginal(original));c.thickness='2';c.straights=['20','20,0'];c.bends[0]={radius:'2',angle:'90',dir:'1'};
 let calls=0;
 const draft=await Runtime.createDraft({state,userText:'Построй проект по чертежу. Толщина 2 мм.',complete:async q=>{calls++;assert.match(q.user,/Толщина 2 мм/);assert.match(q.system,/straights\.length/);assert.match(q.system,/same sheet/);return JSON.stringify(c);},resolveK:async x=>{assert.equal(x.thickness,2);assert.deepEqual(x.radii,[2]);assert.deepEqual(x.angles,[90]);return {k:.4,kSource:'local'};}});
 assert.equal(calls,1);assert.equal(draft.summary.bendCount,1);assert.equal(draft.canAutoApply,false);
});
test('incomplete CAD parameters report the actual failing field and do not call local K or fabricate sizes',async()=>{
 const state={photoDataUrl:original},hash=await Bridge.hashOriginal(original);
 for(const [patch,expected] of [[{straights:[20]},/полок: 1, требуется 2/],[{straights:[20,null]},/полка 2/],[{straights:[20,0]},/полка 2/],[{thickness:null},/толщина/],[{bends:[{radius:2,angle:0,dir:1}]},/угол гиба 1/]]){
   const c={...candidate(hash),...patch};let calls=0;
   await assert.rejects(Runtime.createDraft({state,complete:async()=>{calls++;return JSON.stringify(c);},resolveK:async()=>assert.fail('must not calculate local K before model parameters are valid')}),e=>e.name==='DrawingInputError'&&expected.test(e.message));
   assert.equal(calls,1);
 }
});
test('model can state unreadable drawing dimensions instead of inventing geometry',async()=>{
 const state={photoDataUrl:original},hash=await Bridge.hashOriginal(original);
 let calls=0;
 await assert.rejects(Runtime.createDraft({state,complete:async()=>{calls++;return JSON.stringify({schema:'slesar.sheet-needs-input/1',photoSha256:hash,questions:['Укажите длину второй полки','Укажите толщину материала']});},resolveK:async()=>assert.fail('no K for unreadable geometry')}),e=>e.name==='DrawingInputError'&&/длину второй полки/.test(e.message)&&/толщину материала/.test(e.message));
 assert.equal(calls,1);
 assert.equal(state.sheetCadDocument,undefined);
});

test('0-bend flat plate supports editing thickness, length, width and renders top-down 2D SVG with holes',async()=>{
  const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
  const digest=await require('../bridge/drawing-cad.js').hashOriginal(photo);
  const state={photoDataUrl:photo,material:'steel',thickness:1.5,radius:0,partWidth:55,kfactor:0.4};
  const spec={
    schema:'slesar.sheet-section/1',photoSha256:digest,material:'steel',thickness:1.5,width:55,
    lengths:[{value:136,basis:'outer'}],bends:[],
    holes:[{leg:0,x:31,y:47,basis:'outer',diameter:24},{leg:0,x:12,y:14,basis:'outer',diameter:6.5}],
    missing:[],unsupported:[]
  };
  const draft=await Runtime.createDraft({state,complete:async()=>JSON.stringify(spec),resolveK:async()=>({k:[],kSource:'не требуется — гибов нет'})});
  const applied=await Runtime.applyDraft({state,draft,confirmed:true});
  const doc=applied.sheetCadDocument;
  const svg=Runtime.sectionSvg(doc.prepared,'outer');
  assert.match(svg,/Пластина 136\.00 × 55\.00 мм/);
  assert.match(svg,/data-cad-dim="width"/);
  const revised=Runtime.reviseDocument({document:doc,edits:{thickness:1,k:[],width:56,straights:[140]}});
  assert.equal(revised.prepared.plan.t,1);
  assert.equal(revised.summary.flatWidth,56);
  assert.equal(revised.summary.flatLength,140);
  assert.equal(revised.summary.cutoutCount,2);
});
