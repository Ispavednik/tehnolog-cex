'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Bridge=require('./android-bridge.js');
const SHA='a'.repeat(64);
function candidate(){
  const t=1,k=.4,r=2,angle=90;
  const ba=(r+k*t)*Math.PI/2;
  const length=20+ba+20;
  return {schema:'slesar.cad-candidate/1',sourceImageSha256:SHA,
    blank:{outer:[{u:0,v:0},{u:length,v:0},{u:length,v:20},{u:0,v:20}],holes:[]},
    straights:[20,20],bends:[{radius:r,angle,dir:1}]};
}
const context=()=>({expectedImageSha256:SHA,thickness:1,k:.4});
test('valid candidate produces preview only using application K and thickness',()=>{
  const c=candidate(),before=JSON.stringify(c);
  const p=Bridge.validateCandidate(c,context());
  assert.equal(p.status,'preview_only');
  assert.equal(p.schema,'slesar.cad-preview/1');
  assert.equal(p.sheet.thickness,1);
  assert.equal(p.sheet.k,.4);
  assert.ok(p.mesh.triangles.length>0);
  assert.equal(JSON.stringify(c),before);
});
test('rejects stale source image',()=>{
  const c=candidate();c.sourceImageSha256='b'.repeat(64);
  assert.throws(()=>Bridge.validateCandidate(c,context()),/Drawing changed/);
});
test('rejects unknown candidate fields including model-supplied K',()=>{
  const c=candidate();c.k=.8;
  assert.throws(()=>Bridge.validateCandidate(c,context()),/Unknown or missing/);
});
test('rejects missing/invalid trusted calibration',()=>{
  assert.throws(()=>Bridge.validateCandidate(candidate(),{...context(),k:1}),/K calibration/);
});
test('rejects malformed points and bend fields',()=>{
  const a=candidate();a.blank.outer[0].z=4;
  assert.throws(()=>Bridge.validateCandidate(a,context()),/contour point/);
  const b=candidate();b.bends[0].k=.4;
  assert.throws(()=>Bridge.validateCandidate(b,context()),/bend parameters/);
});
test('rejects geometry whose length does not match tangent and bend schedule',()=>{
  const c=candidate();c.blank.outer[1].u+=3;c.blank.outer[2].u+=3;
  assert.throws(()=>Bridge.validateCandidate(c,context()),/does not agree/);
});
test('rejects overlapping holes through CAD kernel validation',()=>{
  const c=candidate();
  const ring=(x)=>[{u:x,v:5},{u:x+4,v:5},{u:x+4,v:9},{u:x,v:9}];
  c.blank.holes=[ring(5),ring(7)];
  assert.throws(()=>Bridge.validateCandidate(c,context()),/overlap or touch/);
});
