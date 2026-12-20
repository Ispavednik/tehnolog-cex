'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const CAD=require('../cad/sheet-core.js'),Drawing=require('../bridge/drawing-cad.js');
const Session=require('../www/bridge/android-cad-session.js'),AndroidCAD=require('../www/bridge/android-cad.js');
const hash='c'.repeat(64);
const candidate=()=>({
 schema:'slesar.sheet-candidate/1',photoSha256:hash,sectionId:null,material:'steel',thickness:2,
 straights:[20,25],bends:[{radius:2,angle:90,dir:1}],
 blank:{outer:[{op:'M',u:0,v:0},{op:'L',u:{zone:2,at:'end',offset:0},v:0},{op:'L',u:{zone:2,at:'end',offset:0},v:30},{op:'L',u:0,v:30},{op:'Z'}],holes:[]},
 provenance:['material','thickness','straight.0','bend.0.radius','bend.0.angle','bend.0.dir','straight.1','blank.outer'].map(field=>({field,kind:'drawing',source:'test drawing'})),
 missing:[],unsupported:[]
});
function result(){
 const c=candidate(),r=Drawing.buildCandidate(c,{photoSha256:hash,k:.4,kSource:'local test K'});
 return {...r,candidate:c,localK:.4,evidence:null};
}
test('versioned document can be committed and rebuilt without trusting cached geometry',()=>{
 const tx=Session.commit(null,result());
 assert.equal(tx.document.schema,Session.SCHEMA);assert.equal(tx.document.version,1);
 const restored=Session.restoreDocument(tx.document);
 assert.equal(restored.result.summary.bendCount,1);
 assert.equal(restored.result.summary.flatWidth,30);
 assert.deepEqual(restored.document,tx.document);
});
test('undo restores exact prior document only while applied document is unchanged',()=>{
 const previous={schema:Session.SCHEMA,version:1,photoSha256:'a'.repeat(64),candidate:{sentinel:'prior'},localK:.4,kSource:'prior',evidence:null};
 const tx=Session.commit(previous,result());
 assert.deepEqual(Session.undo(tx.document,tx.undo),previous);
 const edited={...tx.document,kSource:'edited'};
 assert.throws(()=>Session.undo(edited,tx.undo),/изменился/);
});
test('legacy projects with no optional CAD document remain valid and empty',()=>{
 assert.equal(Session.restoreDocument(null),null);
 const legacy={profile:'C',segments:[12,30,60,30,12]};
 assert.equal(legacy.sheetCadDocument,undefined);
 assert.equal(Session.restoreDocument(legacy.sheetCadDocument),null);
});
test('tampered schema, source image, local K and candidate geometry are rejected on restore',()=>{
 const doc=Session.commit(null,result()).document;
 assert.throws(()=>Session.restoreDocument({...doc,version:2}),/версия/);
 assert.throws(()=>Session.restoreDocument({...doc,photoSha256:'d'.repeat(64)}),/image mismatch|another image/);
 assert.throws(()=>Session.restoreDocument({...doc,localK:2}),/Local K/);
 const bad=JSON.parse(JSON.stringify(doc));bad.candidate.blank.outer[1].u=9999;
 assert.throws(()=>Session.restoreDocument(bad));
});
test('document builder never accepts preview without source candidate and local calculation provenance',()=>{
 const r=result();
 assert.throws(()=>Session.makeDocument({...r,candidate:null}),/предпросмотра/);
 assert.throws(()=>Session.makeDocument({...r,photoSha256:'d'.repeat(64)}),/другому чертежу/);
 assert.throws(()=>Session.makeDocument({...r,localK:NaN}),/предпросмотра/);
});

test('3D preview responds to intermediate fold fractions and rejects malformed slider values',()=>{
 const r=result(),flat=AndroidCAD.visual(r,[0]),folded=AndroidCAD.visual(r,[1]);
 assert.ok(flat.fold&&folded.fold);assert.notEqual(flat.fold,folded.fold);
 assert.throws(()=>AndroidCAD.visual(r,[1,0]),/fractions/);
 assert.throws(()=>AndroidCAD.visual(r,[1.1]),/fractions/);
});
