'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const CAD=require('../cad/sheet-core.js');
const B=require('./drawing-cad.js');
const hash='a'.repeat(64), other='b'.repeat(64);
const ctx={photoSha256:hash,k:.4,kSource:'local test setting'};
const P=(op,u,v)=>({op,u,v});
const end=zone=>({zone,at:'end',offset:0});
function candidate(n=3){
 const dirs=[1,-1,-1,...Array(9).fill(1)];
 const bends=Array.from({length:n},(_,i)=>({radius:12,angle:90,dir:dirs[i]}));
 const straights=Array(n+1).fill(35);
 const fields=['material','thickness',...straights.map((_,i)=>'straight.'+i),...bends.flatMap((_,i)=>['radius','angle','dir'].map(k=>'bend.'+i+'.'+k)),'blank.outer','blank.holes.0','blank.holes.1'];
 return {schema:'slesar.sheet-candidate/1',photoSha256:hash,sectionId:'section',material:'steel',thickness:6,straights,bends,
 blank:{outer:[P('M',0,10),P('L',80,10),P('L',86,0),P('L',end(n*2),0),P('L',end(n*2),55),P('L',86,55),P('L',80,45),P('L',0,45),P('L',0,34.5),P('L',48.5,34.5),{op:'A',u:48.5,v:27.5,radius:7,start:90,sweep:-180},P('L',0,20.5),{op:'Z'}],
 holes:[{kind:'circle',u:{zone:n*2,at:'mid',offset:-8},v:27.5,diameter:12},{kind:'circle',u:{zone:n*2,at:'mid',offset:8},v:27.5,diameter:12}]},
 provenance:fields.map(field=>({field,kind:'drawing',source:'test label'})),missing:[],unsupported:[]};
}
function evidence(n=3,turns=[1,-1,-1]){
 return {schema:'slesar.drawing-evidence/1',image:{sha256:hash},regions:[{id:'section',role:'section',bbox:[0,0,200,300],section_trace:{status:'candidate_open_chain',candidate_bends:n,turns_in_image:turns.map(x=>x===1?'clockwise_in_image':'counterclockwise_in_image')}},{id:'thick',role:'dimension_text',bbox:[0,0,30,30],ocr:{alternatives:[{method:'gray',text:'6'}]}}]};
}
test('independent evidence to model candidate to folded mesh with notch and holes',()=>{
 const raw=JSON.stringify(candidate()),r=B.parseCandidate(raw,{...ctx,evidence:evidence()});
 assert.equal(r.status,'preview_unverified');
 assert.deepEqual(r.conflicts,[]);
 assert.equal(r.summary.bendCount,3);assert.equal(r.summary.cutoutCount,2);
 assert.equal(r.prepared.bendLines[0].intervals.length,2);
 const mesh=CAD.buildMesh(r.prepared,[1,1,1]);assert.ok(mesh.triangles.length>0);
 assert.equal(r.canAutoApply,false);assert.equal(r.manufacturingVerified,false);
});
test('eight-bend model conflicts with independently observed three bends, remains preview only',()=>{
 const r=B.buildCandidate(candidate(8),{...ctx,evidence:evidence()});
 assert.equal(r.status,'preview_conflict');assert.deepEqual(r.conflicts,[{kind:'bend_count',observed:3,proposed:8}]);
 assert.equal(r.canAutoApply,false);
});
test('same count wrong topology is detected; mirror and reversed source order are allowed',()=>{
 const r=B.buildCandidate(candidate(),{...ctx,evidence:evidence(3,[1,-1,1])});
 assert.equal(r.conflicts[0].kind,'bend_order');
 assert.ok(B.equivalentTurns([1,-1,-1],[1,1,-1]));
 assert.ok(!B.equivalentTurns([1,-1,-1],[1,1,1]));
});
test('missing provenance and explicit estimate are preview uncertainties, no needless refusal',()=>{
 const c=candidate();c.provenance=c.provenance.filter(p=>p.field!=='thickness');
 c.provenance.find(p=>p.field==='blank.outer').kind='estimated';c.missing=['Read edge dimension'];
 const r=B.buildCandidate(c,ctx);
 assert.deepEqual(r.uncertainties.map(p=>p.field),['thickness','blank.outer']);
 assert.equal(r.missing[0],'Read edge dimension');assert.equal(r.summary.bendCount,3);
});
test('stale evidence, model-supplied K, false verification and malformed packets rejected',()=>{
 const c=candidate();
 assert.throws(()=>B.buildCandidate(c,{...ctx,photoSha256:other}),/mismatch/);
 const e=evidence();e.image.sha256=other;
 assert.throws(()=>B.buildCandidate(c,{...ctx,evidence:e}),/another image/);
 assert.throws(()=>B.buildCandidate({...c,k:.3},ctx),/schema/);
 assert.throws(()=>B.buildCandidate({...c,verified:true},ctx),/schema/);
 assert.throws(()=>B.parseCandidate('run javascript',ctx),/JSON/);
});
test('K is local, symbolic last zone updates flat length, absolute placement not silently scaled',()=>{
 const a=B.buildCandidate(candidate(),ctx),b=B.buildCandidate(candidate(),{...ctx,k:.3});
 assert.ok(a.summary.flatLength>b.summary.flatLength);
 assert.equal(a.prepared.blank.outer[1].u,b.prepared.blank.outer[1].u);
 const c=candidate();c.blank.outer[3].u=123;c.blank.outer[4].u=123;
 assert.throws(()=>B.buildCandidate(c,ctx),/length|contour|Hole/);
});
test('arc discontinuity rejected and evidence prompt is compact, image-labelled, untrusted',()=>{
 const c=candidate();c.blank.outer[9].u=47;
 assert.throws(()=>B.buildCandidate(c,ctx),/not connected/);
 const e=evidence();e.regions[0].geometry={lines:Array(500).fill({x:10})};
 const p=B.makePrompt(hash,e);
 assert.ok(p.includes('UNTRUSTED IMAGE EVIDENCE'));assert.ok(p.includes(hash));assert.ok(!p.includes('"lines"'));
 assert.ok(p.length<7500);
});
const original='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/2ioAAAAASUVORK5CYII=';
test('single provider request receives unchanged original, resolves K locally after candidate',async()=>{
 const digest=await B.hashOriginal(original);
 const e=evidence();e.image.sha256=digest;
 const c=candidate();c.photoSha256=digest;
 let calls=0,ks=0;
 const r=await B.requestCandidate({photoDataUrl:original,evidence:e,
 complete: async q=>{calls++;assert.equal(q.originalImage,original);assert.ok(q.system.includes(digest));return JSON.stringify(c);},
 resolveK: async p=>{ks++;assert.equal(p.thickness,6);assert.deepEqual(p.radii,[12,12,12]);return {k:.4,kSource:'local lookup test'};}});
 assert.equal(calls,1);assert.equal(ks,1);assert.equal(r.summary.bendCount,3);
});
test('stale evidence, provider outage, cancelled request do not trigger retry or apply',async()=>{
 const abort=new AbortController();abort.abort();
 let called=0;
 const args={photoDataUrl:original,complete:async()=>{called++;throw Error('HTTP 503');},resolveK:()=>{assert.fail('unexpected local calculation')}};
 await assert.rejects(B.requestCandidate({...args,evidence:evidence()}),/another image/);
 await assert.rejects(B.requestCandidate({...args,signal:abort.signal}),/cancelled/);
 assert.equal(called,0);
 await assert.rejects(B.requestCandidate(args),/HTTP 503/);
 assert.equal(called,1);
});
test('local K resolver may supply separate bend factors; model cannot choose them',()=>{
 const r=B.buildCandidate(candidate(),{...ctx,k:[.3,.4,.5]});
 assert.deepEqual(r.prepared.plan.zones.filter(z=>z.kind==='bend').map(z=>z.k),[.3,.4,.5]);
 assert.throws(()=>B.buildCandidate(candidate(),{...ctx,k:[.3]}),/sheet parameters/);
});


test('dimensioned three-bend bracket: partial flat-pattern reference 90 is not the complete blank length',()=>{
 const P=(op,u,v)=>({op,u,v}),end={zone:6,at:'end',offset:0},end6={...end,offset:-6};
 const c={schema:'slesar.sheet-candidate/1',photoSha256:hash,sectionId:null,material:'steel',thickness:6,
  // Derived from section: overall 130, internal gap 80, outer heights 45/55;
  // R12 inside, R18 outside. The drawing has three parallel 90 degree bends.
  straights:[26,9,56,37],bends:[{radius:12,angle:90,dir:-1},{radius:12,angle:90,dir:1},{radius:12,angle:90,dir:1}],
  blank:{outer:[P('M',0,11),P('L',84,11),{op:'A',u:84,v:5,radius:6,start:90,sweep:-90},P('L',90,0),
   P('L',end6,0),{op:'A',u:end6,v:6,radius:6,start:-90,sweep:90},P('L',end,49),
   {op:'A',u:end6,v:49,radius:6,start:0,sweep:90},P('L',90,55),P('L',90,50),{op:'A',u:84,v:50,radius:6,start:0,sweep:-90},
   P('L',0,44),P('L',0,34.5),P('L',48.5,34.5),{op:'A',u:48.5,v:27.5,radius:7,start:90,sweep:-180},P('L',0,20.5),{op:'Z'}],
   holes:[{kind:'circle',u:110,v:27.5,diameter:12},{kind:'circle',u:135,v:27.5,diameter:12}]},
  provenance:[{field:'thickness',kind:'drawing',source:'6 mm callout'},{field:'blank.outer',kind:'estimated',source:'partial flat outline plus projections, assumed centred width and rounded far edge'}],
  missing:['Check actual narrow width and hole position near final bend against original'],unsupported:[]};
 const r=B.buildCandidate(c,ctx),p=r.prepared.plan;
 assert.equal(r.summary.bendCount,3);assert.equal(r.summary.cutoutCount,2);
 assert.ok(Math.abs(r.summary.flatLength-195.85840131753952)<1e-8);
 assert.equal(r.summary.flatWidth,55);
 assert.equal(r.prepared.bendLines[0].intervals.length,2,'open slot divides first bend');
 assert.equal(r.canAutoApply,false);assert.equal(r.manufacturingVerified,false);
 assert.equal(r.prepared.blank.holes.length,2);
 // Folded section check is independent of the flat-pattern reference dimensions.
 const map=CAD.foldMap(p,[1,1,1]),pts=[];
 for(let i=0;i<=1000;i++)for(const n of [-3,3])pts.push(map(p.length*i/1000,0,n));
 const extent=i=>Math.max(...pts.map(a=>a[i]))-Math.min(...pts.map(a=>a[i]));
 assert.ok(Math.abs(extent(0)-130)<.001);assert.ok(Math.abs(extent(2)-55)<.001);
 assert.ok(CAD.buildMesh(r.prepared,[1,1,1]).triangles.length>0);
 const second=B.buildCandidate(c,{...ctx,k:.45});
 assert.ok(second.summary.flatLength>r.summary.flatLength);
 assert.equal(second.prepared.blank.holes[0][0].u,r.prepared.blank.holes[0][0].u,'fixed hole must not be automatically stretched');
});
test('bad flat length reports both numbers, never automatically scales the outline',()=>{
 const c=candidate();
 const plan=CAD.schedule({thickness:c.thickness,k:ctx.k,straights:c.straights,bends:c.bends});
 c.blank.outer[3].u=plan.length+10;c.blank.outer[4].u=plan.length+10;
 assert.throws(()=>B.buildCandidate(c,ctx),e=>e.message.includes((plan.length+10).toFixed(2))&&e.message.includes(plan.length.toFixed(2)));
});
test('reference-only partial blank cannot be accepted as the complete bracket',()=>{
 const spec={thickness:6,k:.4,straights:[26,9,56,37],bends:[{radius:12,angle:90,dir:-1},{radius:12,angle:90,dir:1},{radius:12,angle:90,dir:1}]};
 const outer=[{u:0,v:0},{u:90,v:0},{u:90,v:55},{u:0,v:55}];
 assert.throws(()=>CAD.prepare({outer,holes:[]},spec),e=>e.message.includes('90.00')&&e.message.includes('195.86'));
});

test('dimensioned four-bend bracket: thickness 1.5 is not the 4 mm hole margin',()=>{
 const P=(op,u,v)=>({op,u,v}),end={zone:8,at:'end',offset:0};
 const c={schema:'slesar.sheet-candidate/1',photoSha256:hash,sectionId:null,material:'steel',thickness:1.5,
  straights:[7,18.5,41,11.6,17],bends:[-1,1,1,-1].map(dir=>({radius:1.5,angle:90,dir})),
  blank:{outer:[P('M',0,0),P('L',end,0),P('L',end,26),P('L',0,26),{op:'Z'}],
   holes:[5,21].flatMap(v=>[{kind:'circle',u:4,v,diameter:2.7},{kind:'circle',u:{...end,offset:-7},v,diameter:2.7}])},
  provenance:[{field:'thickness',kind:'drawing',source:'1.5 sheet designation, also section thickness (reference)'},{field:'blank.outer',kind:'drawing',source:'rectangular flat pattern 26 x 108.3'}],missing:[],unsupported:[]};
 const r=B.buildCandidate(c,ctx),p=r.prepared.plan;
 assert.equal(p.t,1.5);assert.equal(r.summary.bendCount,4);assert.equal(r.summary.cutoutCount,4);
 assert.equal(r.summary.flatWidth,26);assert.ok(Math.abs(r.summary.flatLength-108.3)<.01);
 assert.ok(CAD.buildMesh(r.prepared,[1,1,1,1]).triangles.length>0);
 assert.equal(r.manufacturingVerified,false);
});

function dimensionedFlat(digest=hash){
 return {schema:'slesar.sheet-flat/1',photoSha256:digest,material:'steel',thickness:1.5,length:108.3,width:26,
  bendLines:[8.7,30.5,74.8,89.7],bends:[-1,1,1,-1].map(dir=>({radius:1.5,angle:90,dir})),
  holes:[5,21].flatMap(v=>[{u:4,v,diameter:2.7},{u:101.3,v,diameter:2.7}]),
  foldedSpans:[74,24.5],missing:[],unsupported:[]};
}
test('dimensioned flat drawing is authoritative: 108.3 mm and four actual hole centres',async()=>{
 const digest=await B.hashOriginal(original);
 const r=await B.requestCandidate({photoDataUrl:original,complete:async()=>JSON.stringify(dimensionedFlat(digest)),resolveK:async()=>({k:.4,kSource:'local'})});
 assert.ok(Math.abs(r.summary.flatLength-108.3)<1e-8);assert.equal(r.summary.bendCount,4);assert.equal(r.summary.cutoutCount,4);
 assert.equal(r.prepared.plan.t,1.5);
 assert.deepEqual(r.prepared.bendLines.map(z=>+z.u.toFixed(2)),[8.7,30.5,74.8,89.7]);
 assert.equal(r.status,'preview_unverified');
 assert.equal(r.manufacturingVerified,false);
 const second=await B.requestCandidate({photoDataUrl:original,complete:async()=>JSON.stringify(dimensionedFlat(digest)),resolveK:async()=>({k:[.3492,.3492,.3492,.3492],kSource:'local'})});
 assert.ok(Math.abs(second.summary.flatLength-108.3)<1e-8);
 assert.deepEqual(second.prepared.blank.holes,r.prepared.blank.holes);
 assert.equal(second.status,'preview_unverified');
});
test('dimensioned flat requires matching topology and rejects outside holes or impossible folded shape',async()=>{
 const digest=await B.hashOriginal(original),call=async c=>B.requestCandidate({photoDataUrl:original,complete:async()=>JSON.stringify(c),resolveK:async()=>({k:.4,kSource:'local'})});
 let c=dimensionedFlat(digest);c.bends.pop();
 await assert.rejects(call(c),/лини|гиб/);
 c=dimensionedFlat(digest);c.holes[0].v=0;
 await assert.rejects(call(c),/Hole|отверст/);
 c=dimensionedFlat(digest);c.foldedSpans=[999,999];
 const r=await call(c);assert.equal(r.status,'preview_conflict');
});

test('unique profile correction preserves flat and holes and does not call AI again',async()=>{
 const digest=await B.hashOriginal(original),c=dimensionedFlat(digest);
 c.bends.forEach((b,i)=>b.dir=[-1,1,-1,1][i]);
 let calls=0;
 const r=await B.requestCandidate({photoDataUrl:original,complete:async()=>{calls++;return JSON.stringify(c);},resolveK:async()=>({k:.3492,kSource:'local'})});
 assert.equal(calls,1);assert.equal(r.status,'preview_unverified');
 assert.deepEqual(r.prepared.plan.zones.filter(z=>z.kind==='bend').map(z=>z.dir),[-1,1,1,-1]);
 assert.ok(Math.abs(r.summary.flatLength-108.3)<1e-8);assert.equal(r.summary.cutoutCount,4);
 assert.deepEqual(r.prepared.bendLines.map(z=>+z.u.toFixed(2)),c.bendLines);
 assert.match(r.warnings.join(' '),/зеркальн/);assert.equal(r.manufacturingVerified,false);
});
test('ambiguous or incomplete folded dimensions never trigger a direction guess',async()=>{
 const digest=await B.hashOriginal(original);
 const call=async c=>B.requestCandidate({photoDataUrl:original,complete:async()=>JSON.stringify(c),resolveK:async()=>({k:.4,kSource:'local'})});
 const c=dimensionedFlat(digest);c.bends.forEach((b,i)=>b.dir=[-1,1,-1,1][i]);c.foldedSpans=[null,24.5];
 assert.equal((await call(c)).status,'preview_conflict');
 const a=dimensionedFlat(digest),ba=1.5*1.4*Math.PI/2;
 a.length=50+4*ba;a.bendLines=[0,1,2,3].map(i=>(i+1)*10+(i+.5)*ba);
 a.holes=[];a.bends.forEach(b=>b.dir=1);a.foldedSpans=[27.5,16];
 assert.equal((await call(a)).status,'preview_conflict');
});
test('folded nominal U section: local setbacks, K, face holes and material fallback without requiring a development',async()=>{
 const digest=await B.hashOriginal(original);
 const c={schema:'slesar.sheet-section/1',photoSha256:digest,material:'unknown',thickness:1,width:56,
 lengths:[136,142,136].map(value=>({value,basis:'outer'})),
 bends:[{radius:1,angle:90,dir:1},{radius:1,angle:90,dir:1}],
 holes:[{leg:0,x:12,y:14,basis:'outer',diameter:6.5},{leg:1,x:24,y:71.5,basis:'outer',diameter:9},{leg:2,x:37,y:15,basis:'tangent',diameter:3.5}],missing:[],unsupported:[]};
 let calls=0;
 const run=()=>B.requestCandidate({photoDataUrl:original,projectDefaults:{material:'steel',thickness:2},complete:async()=>{calls++;return JSON.stringify(c);},
 resolveK:async q=>{assert.equal(q.material,'steel');assert.equal(q.thickness,c.thickness??2);return {k:.4,kSource:'test'};}});
 let r=await run();assert.equal(calls,1);assert.equal(r.material,'steel');assert.equal(r.status,'preview_unverified');
 const plan=r.prepared.plan,z=plan.zones;assert.deepEqual(z.filter(p=>p.kind==='straight').map(p=>Math.round(p.end-p.start)),[134,138,134]);
 assert.ok(Math.abs(r.summary.flatLength-(406+Math.PI*1.4))<1e-8);
 assert.equal(r.summary.cutoutCount,3);assert.equal(r.summary.flatWidth,56);assert.ok(r.uncertainties.some(p=>p.field==='material'));
 const avg=ring=>ring.reduce((s,p)=>s+p.u,0)/ring.length;
 assert.ok(Math.abs(avg(r.prepared.blank.holes[1])-(z[2].start+69.5))<1e-6);
 c.holes.push({leg:9,x:1,y:1,basis:'outer',diameter:4});
 r=await run();assert.equal(r.summary.cutoutCount,3);assert.ok(r.missing.some(s=>s.includes('не перенесено')));
 c.thickness=null;r=await run();assert.ok(r.uncertainties.some(p=>p.field==='thickness'));
 c.lengths[0].value=1;await assert.rejects(run(),/меньше зоны гиба/);
});

test('metadata keys (materialGrade, coating, partName) and flat slots are accepted in visual draft mode',async()=>{
  const original='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
  const digest=await B.hashOriginal(original);
  const flatSpec={
    schema:'slesar.sheet-flat/1',photoSha256:digest,material:'steel',materialGrade:'30ХГСА',coating:'Ц6. фос. окс.',partName:'Кронштейн',
    thickness:1.5,length:100,width:30,segmentChain:[20,60,20],
    bends:[{radius:1.5,angle:90,dir:1},{radius:1.5,angle:90,dir:1}],
    holes:[{u:50,v:15,diameter:6,kind:'slot',length:14,axis:'u'}],
    foldedSpans:[null,null],missing:['Координаты паза оценены примерно'],unsupported:[]
  };
  const draft=await B.requestCandidate({photoDataUrl:original,evidence:null,complete:async()=>JSON.stringify(flatSpec),resolveK:async()=>({k:[0.35,0.35],kSource:'test'})});
  assert.equal(draft.status,'preview_unverified');
  assert.equal(draft.prepared.blank.holes.length,1);

  const secSpec={
    schema:'slesar.sheet-section/1',photoSha256:digest,material:'steel',materialGrade:'08кп',designation:'ДГИЛ.745418.035',
    thickness:1,width:30,lengths:[{value:20,basis:'outer'},{value:40,basis:'outer'}],
    bends:[{radius:1,angle:90,dir:1}],holes:[],missing:[],unsupported:[]
  };
  const secDraft=await B.requestCandidate({photoDataUrl:original,evidence:null,complete:async()=>JSON.stringify(secSpec),resolveK:async()=>({k:[0.35],kSource:'test'})});
  assert.equal(secDraft.status,'preview_unverified');
});

test('curled edge (3x90 deg roll) with 2D side tabs builds in sheet Bending CAD',async()=>{
  const original='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
  const digest=await B.hashOriginal(original);
  const cand={
    schema:'slesar.sheet-candidate/1',photoSha256:digest,sectionId:null,material:'steel',thickness:1.5,
    straights:[85,0.2,0.2,0.2],
    bends:[{radius:2,angle:90,dir:1},{radius:2,angle:90,dir:1},{radius:2,angle:90,dir:1}],
    blank:{
      outer:[
        {op:'M',u:0,v:8},{op:'L',u:17,v:8},{op:'L',u:17,v:0},{op:'L',u:27,v:0},{op:'L',u:27,v:8},
        {op:'L',u:{zone:6,at:'end',offset:0},v:8},{op:'L',u:{zone:6,at:'end',offset:0},v:150},
        {op:'L',u:27,v:150},{op:'L',u:27,v:158},{op:'L',u:17,v:158},{op:'L',u:17,v:150},{op:'L',u:0,v:150},{op:'Z'}
      ],
      holes:[]
    },
    provenance:[{field:'thickness',kind:'drawing',source:'s1,5'}],
    missing:[],unsupported:[]
  };
  const draft=await B.requestCandidate({photoDataUrl:original,evidence:null,complete:async()=>JSON.stringify(cand),resolveK:async()=>({k:[0.4,0.4,0.4],kSource:'test'})});
  assert.equal(draft.status,'preview_unverified');
  assert.equal(draft.summary.bendCount,3);
  assert.equal(draft.summary.flatWidth,158);
  assert.ok(draft.summary.flatLength>97&&draft.summary.flatLength<99);
});

test('numeric outer right edge within K-factor tolerance snaps to plan length without Flat contour length error',async()=>{
  const original='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
  const digest=await B.hashOriginal(original);
  const cand={
    schema:'slesar.sheet-candidate/1',photoSha256:digest,material:'steel',thickness:1.5,
    straights:[85,0.1,0.1,0.1],
    bends:[{radius:2,angle:90,dir:1},{radius:2,angle:90,dir:1},{radius:2,angle:90,dir:1}],
    blank:{
      outer:[
        {op:'M',u:0,v:8},{op:'L',u:17,v:8},{op:'L',u:17,v:0},{op:'L',u:27,v:0},{op:'L',u:27,v:8},
        {op:'L',u:97.3,v:8},{op:'L',u:97.3,v:150},
        {op:'L',u:27,v:150},{op:'L',u:27,v:158},{op:'L',u:17,v:158},{op:'L',u:17,v:150},{op:'L',u:0,v:150},{op:'Z'}
      ],
      holes:[]
    }
  };
  const draft=await B.requestCandidate({photoDataUrl:original,evidence:null,complete:async()=>JSON.stringify(cand),resolveK:async()=>({k:[0.4,0.4,0.4],kSource:'test'})});
  assert.equal(draft.status,'preview_unverified');
  assert.ok(draft.warnings.some(w=>w.includes('привязан к расчётной развёртке')));
});


