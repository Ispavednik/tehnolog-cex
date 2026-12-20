(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./sheet-core.js'));
  else root.SlesarAndroidCadBridge=factory(root.SlesarSheetCore);
})(typeof globalThis!=='undefined'?globalThis:this,function(CAD){
'use strict';
if(!CAD)throw new Error('SlesarSheetCore is required');
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
const fail=m=>{throw new Error(m);};
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const SHA=/^[a-f0-9]{64}$/;
function validateCandidate(candidate,context){
  // This bridge is preview-only. It never mutates application state or writes storage.
  if(!exact(candidate,['schema','sourceImageSha256','blank','straights','bends']))fail('Unknown or missing CAD candidate fields');
  if(candidate.schema!=='slesar.cad-candidate/1')fail('Unsupported CAD candidate schema');
  if(typeof candidate.sourceImageSha256!=='string'||!SHA.test(candidate.sourceImageSha256))fail('Invalid source image SHA-256');
  if(!context||typeof context!=='object'||typeof context.expectedImageSha256!=='string'||
     !SHA.test(context.expectedImageSha256)||candidate.sourceImageSha256!==context.expectedImageSha256)
    fail('Drawing changed; request a new analysis before preview');
  if(!finite(context.thickness)||context.thickness<=0||context.thickness>1000)fail('Invalid application-owned sheet thickness');
  if(!(finite(context.k)&&context.k>=0&&context.k<=.8) &&
     !(Array.isArray(context.k)&&context.k.length===candidate.bends.length&&context.k.every(v=>finite(v)&&v>=0&&v<=.8)))
    fail('Invalid application-owned K calibration');
  if(!exact(candidate.blank,['outer','holes'])||!Array.isArray(candidate.blank.outer)||
     !Array.isArray(candidate.blank.holes)||candidate.blank.outer.length<3||
     candidate.blank.outer.length>256||candidate.blank.holes.length>32)fail('Invalid blank structure');
  const rings=[candidate.blank.outer,...candidate.blank.holes];
  for(const ring of rings){
    if(!Array.isArray(ring)||ring.length<3||ring.length>256)fail('Invalid contour ring');
    for(const p of ring)if(!exact(p,['u','v'])||!finite(p.u)||!finite(p.v))fail('Invalid contour point');
  }
  if(!Array.isArray(candidate.straights)||!Array.isArray(candidate.bends)||
     candidate.bends.length<1||candidate.bends.length>12||
     candidate.straights.length!==candidate.bends.length+1||
     !candidate.straights.every(v=>finite(v)&&v>0&&v<=100000))fail('Invalid bend schedule');
  for(const bend of candidate.bends){
    if(!exact(bend,['radius','angle','dir'])||!finite(bend.radius)||bend.radius<=0||
       !finite(bend.angle)||bend.angle<=0||bend.angle>=180||![1,-1].includes(bend.dir))
      fail('Invalid bend parameters');
  }
  // Never accept K or thickness from the model. Both come from trusted app context.
  const blank={outer:candidate.blank.outer.map(p=>({u:p.u,v:p.v})),
               holes:candidate.blank.holes.map(r=>r.map(p=>({u:p.u,v:p.v})))};
  const spec={thickness:context.thickness,k:Array.isArray(context.k)?context.k.slice():context.k,
              straights:candidate.straights.slice(),
              bends:candidate.bends.map(b=>({radius:b.radius,angle:b.angle,dir:b.dir}))};
  const prepared=CAD.prepare(blank,spec,context.maxAngleStep===undefined?8:context.maxAngleStep);
  const fractions=prepared.plan.zones.filter(z=>z.kind==='bend').map(()=>0);
  const mesh=CAD.buildMesh(prepared,fractions);
  return {
    status:'preview_only',
    schema:'slesar.cad-preview/1',
    sourceImageSha256:candidate.sourceImageSha256,
    blank:{outer:prepared.blank.outer,holes:prepared.blank.holes},
    sheet:{thickness:context.thickness,k:spec.k},
    bendLines:prepared.bendLines,
    flatArea:prepared.flat.area,
    flatLength:prepared.plan.length,
    mesh,
    warnings:['Geometry is a model proposal, not verified drawing truth.',
      'Preview is not committed to the active project.',
      'No press-brake tooling, machine collision, strength or manufacturing validation is performed.']
  };
}
return {validateCandidate};
});
