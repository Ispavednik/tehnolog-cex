(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./drawing-cad.js'));
  else root.SlesarAndroidCADSession=factory(root.SlesarDrawingCAD);
})(typeof globalThis!=='undefined'?globalThis:this,function(Drawing){
'use strict';
const SCHEMA='slesar.android-cad-document';
const VERSION=1;
const UNDO_SCHEMA='slesar.android-cad-undo/1';
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
const exact=(v,keys)=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function makeDocument(result){
  if(!object(result)||!object(result.candidate)||!Array.isArray(result.localK) && !(typeof result.localK==='number'&&Number.isFinite(result.localK))||
     typeof result.photoSha256!=='string'||typeof result.kSource!=='string'||!result.kSource.trim())throw Error('Нет проверенного CAD-предпросмотра');
  if(result.candidate.photoSha256!==result.photoSha256)throw Error('CAD-модель относится к другому чертежу');
  const document={schema:SCHEMA,version:VERSION,photoSha256:result.photoSha256,
    candidate:clone(result.candidate),localK:clone(result.localK),kSource:result.kSource,
    evidence:clone(result.evidence??null)};
  // Rebuild before accepting a document. This repeats all geometry, provenance,
  // image identity, local K and independent-topology validation.
  Drawing.buildCandidate(document.candidate,{photoSha256:document.photoSha256,k:document.localK,kSource:document.kSource,evidence:document.evidence});
  return document;
}
function restoreDocument(document){
  if(document==null)return null;
  if(!exact(document,['schema','version','photoSha256','candidate','localK','kSource','evidence'])||
     document.schema!==SCHEMA||document.version!==VERSION)throw Error('Неподдерживаемая версия CAD-документа');
  const rebuilt=Drawing.buildCandidate(document.candidate,{photoSha256:document.photoSha256,k:document.localK,kSource:document.kSource,evidence:document.evidence});
  return {document:clone(document),result:rebuilt};
}
function commit(previous,result){
  const document=makeDocument(result),before=clone(previous??null);
  return {document,undo:{schema:UNDO_SCHEMA,previous:before,applied:clone(document)}};
}
function undo(current,token){
  if(!exact(token,['schema','previous','applied'])||token.schema!==UNDO_SCHEMA)throw Error('Некорректная запись отката CAD');
  if(JSON.stringify(current??null)!==JSON.stringify(token.applied))throw Error('CAD-документ изменился после применения. Откат отменён во избежание потери данных.');
  return clone(token.previous);
}
return {SCHEMA,VERSION,makeDocument,restoreDocument,commit,undo};
});
