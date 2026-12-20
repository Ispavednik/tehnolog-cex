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
 assert.ok(p.length<5000);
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
