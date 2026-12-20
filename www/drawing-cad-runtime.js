'use strict';
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('../bridge/drawing-cad.js'),require('../cad/sheet-core.js'));
  else root.SlesarDrawingCadRuntime=factory(root.SlesarDrawingCAD,root.SlesarSheetCore);
})(typeof globalThis!=='undefined'?globalThis:this,function(Bridge,CAD){
  if(!Bridge||!CAD)throw new Error('CAD bridge dependencies are not loaded');
  const fail=m=>{throw new Error(m);};
  const validState=s=>!!s&&typeof s==='object'&&typeof s.photoDataUrl==='string'&&s.photoDataUrl.startsWith('data:image/')&&
    (s.projectId==null||typeof s.projectId==='string'||typeof s.projectId==='number');
  const REVISION_KEYS=['projectId','projectName','profile','dimMode','material','thickness','radius','kfactor','kMode','manualK','kCalibration','kUserSet','partWidth','segments','box','plate','faceFeatures','cyl','cone','custom','sketchPrimitive','drawingUncertainty','tol','tools','sheetCadDocument'];
  const revisionOf=s=>JSON.stringify(REVISION_KEYS.map(k=>[k,s[k]===undefined?null:s[k]]));
  async function createDraft({state,evidence=null,complete,resolveK,signal,userText}){
    if(!validState(state))fail('Сначала откройте проект и загрузите исходный чертёж');
    if(typeof complete!=='function'||typeof resolveK!=='function')fail('Не подключён существующий провайдер или локальный K-расчёт');
    const projectId=state.projectId??null,photoDataUrl=state.photoDataUrl,revision=revisionOf(state);
    const draft=await Bridge.requestCandidate({photoDataUrl,evidence,complete,resolveK,signal,userText});
    return Object.freeze({schema:'slesar.sheet-draft/1',projectId,revision,photoSha256:draft.photoSha256,
      status:draft.status,prepared:draft.prepared,summary:draft.summary,material:draft.material,
      kSource:draft.kSource,provenance:draft.provenance,uncertainties:draft.uncertainties,
      missing:draft.missing,unsupported:draft.unsupported,conflicts:draft.conflicts,warnings:draft.warnings,
      canAutoApply:false,manufacturingVerified:false});
  }
  async function isFresh(state,draft){
    if(!validState(state)||!draft||draft.schema!=='slesar.sheet-draft/1'||(state.projectId??null)!==draft.projectId||revisionOf(state)!==draft.revision)return false;
    try{return await Bridge.hashOriginal(state.photoDataUrl)===draft.photoSha256;}catch(_){return false;}
  }
  async function applyDraft({state,draft,confirmed=false}){
    if(confirmed!==true)fail('Нужно явное подтверждение применения черновика');
    if(!await isFresh(state,draft))fail('Проект или исходный чертёж изменился. Постройте черновик заново');
    if(draft.status==='preview_conflict')fail('Есть конфликт с независимыми данными чертежа. Исправьте его перед применением');
    const document={schema:'slesar.sheet-cad-document/1',photoSha256:draft.photoSha256,
      material:draft.material,prepared:draft.prepared,summary:draft.summary,kSource:draft.kSource,
      provenance:draft.provenance,uncertainties:draft.uncertainties,missing:draft.missing,
      unsupported:draft.unsupported,conflicts:draft.conflicts,warnings:draft.warnings,manufacturingVerified:false};
    return {...state,sheetCadDocument:document};
  }
  function reviseDocument({document,edits}){
    if(!document||document.schema!=='slesar.sheet-cad-document/1'||!document.prepared||!edits||typeof edits!=='object'||Array.isArray(edits))fail('Нет сохранённой CAD-модели или параметров уточнения');
    const allowed=['material','thickness','k','bends'];
    if(Object.keys(edits).some(k=>!allowed.includes(k)))fail('Недопустимое поле ручного уточнения');
    const old=document.prepared,oldZones=old.plan?.zones;
    if(!Array.isArray(oldZones)||!old.blank||!Array.isArray(old.blank.outer)||!Array.isArray(old.blank.holes))fail('CAD-модель не поддерживает параметрическое уточнение');
    const straights=oldZones.filter(z=>z.kind==='straight').map(z=>z.end-z.start);
    const bends=oldZones.filter(z=>z.kind==='bend').map(z=>({radius:z.r,angle:z.alpha*180/Math.PI,dir:z.dir}));
    if(!bends.length||straights.length!==bends.length+1)fail('Неполная последовательность гибов');
    if(edits.bends!==undefined){
      if(!Array.isArray(edits.bends)||edits.bends.length!==bends.length)fail('Число гибов нельзя менять при уточнении параметров');
      bends.forEach((b,i)=>{
        const patch=edits.bends[i];if(patch==null)return;
        if(typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(k=>!['radius','angle','dir'].includes(k)))fail('Недопустимые параметры гиба');
        bends[i]={radius:patch.radius??b.radius,angle:patch.angle??b.angle,dir:patch.dir??b.dir};
      });
    }
    const thickness=edits.thickness??old.plan.t,k=edits.k??old.plan.k,material=edits.material??document.material;
    if((material!==document.material||thickness!==old.plan.t)&&edits.k===undefined)fail('При изменении материала или толщины нужно явно подтвердить новый K-фактор');
    if(!['steel','stainless','aluminum','unknown'].includes(material))fail('Неизвестный материал');
    const nextPlan=CAD.schedule({thickness,k,straights,bends});
    if(oldZones.length!==nextPlan.zones.length)fail('Структура гибов изменилась');
    const mapU=u=>{
      const index=oldZones.findIndex((z,i)=>u<=z.end+1e-7&&(u>=z.start-1e-7||i===0));
      if(index<0)fail('Координата контура вне исходной развёртки');
      const a=oldZones[index],b=nextPlan.zones[index],span=a.end-a.start;
      const t=span>1e-9?Math.max(0,Math.min(1,(u-a.start)/span)):0;
      return b.start+(b.end-b.start)*t;
    };
    const remap=ring=>ring.map(p=>({u:mapU(p.u),v:p.v}));
    const blank={outer:remap(old.blank.outer),holes:old.blank.holes.map(remap)};
    const prepared=CAD.prepare(blank,{thickness,k,straights,bends});
    const changed=[];
    if(edits.material!==undefined&&material!==document.material)changed.push('material');
    if(edits.thickness!==undefined&&thickness!==old.plan.t)changed.push('thickness');
    if(edits.k!==undefined)changed.push('k');
    if(edits.bends!==undefined)changed.push('bends');
    const manualEdits=[...(document.manualEdits||[]),...changed.map(field=>({field,kind:'manual',source:'Пользовательское уточнение',at:new Date().toISOString()}))];
    return {...document,material,prepared,summary:{flatLength:prepared.blank.length,flatWidth:prepared.blank.width,
      flatArea:prepared.blank.netArea,bendCount:bends.length,cutoutCount:prepared.blank.holes.length},
      kSource:edits.k!==undefined?'ручной K пользователя':document.kSource,
      manualEdits,manufacturingVerified:false};
  }
  function drawFlat(ctx,prepared,width,height){
    if(!ctx||!prepared||!prepared.blank||!prepared.flat)fail('Нет подготовленной развёртки');
    const b=prepared.blank,scale=Math.min((width-24)/Math.max(1,b.length),(height-24)/Math.max(1,b.width));
    if(!Number.isFinite(scale)||scale<=0)fail('Недостаточная область просмотра');
    const x0=(width-b.length*scale)/2,y0=(height-b.width*scale)/2,minV=Math.min(...b.outer.map(p=>p.v));
    const point=p=>[x0+p.u*scale,y0+(p.v-minV)*scale];
    ctx.clearRect(0,0,width,height);ctx.save();ctx.lineWidth=1.5;ctx.strokeStyle='#d9e7ef';ctx.fillStyle='rgba(86,145,176,.24)';
    ctx.beginPath();b.outer.forEach((p,i)=>{const [x,y]=point(p);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.closePath();ctx.fill();ctx.stroke();
    ctx.fillStyle='#172b3b';ctx.strokeStyle='#172b3b';
    for(const h of b.holes){ctx.beginPath();h.forEach((p,i)=>{const [x,y]=point(p);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.closePath();ctx.fill();ctx.stroke();}
    ctx.setLineDash([5,4]);ctx.strokeStyle='#f2b84b';ctx.lineWidth=1.2;
    for(const z of prepared.bendLines||[])for(const [a,c] of z.intervals){const [x1,y1]=point({u:z.u,v:a}),[x2,y2]=point({u:z.u,v:c});ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();}
    ctx.restore();return {scale,flatLength:b.length,flatWidth:b.width};
  }
  function buildFoldedMesh(prepared,fractions){
    const count=prepared.plan.zones.filter(z=>z.kind==='bend').length;
    return CAD.buildMesh(prepared,fractions??Array(count).fill(1));
  }
  function drawFolded(ctx,mesh,width,height){
    if(!ctx||!mesh||!Array.isArray(mesh.triangles))fail('Нет 3D-сетки');
    ctx.clearRect(0,0,width,height);
    const vertices=mesh.triangles.flatMap(t=>[t.a,t.b,t.c]);
    if(!vertices.length)return {triangles:0};
    const project=p=>({x:p[0]-p[1]*.45,y:p[2]-p[1]*.35});
    const pts=vertices.map(project),minX=Math.min(...pts.map(p=>p.x)),maxX=Math.max(...pts.map(p=>p.x)),minY=Math.min(...pts.map(p=>p.y)),maxY=Math.max(...pts.map(p=>p.y));
    const scale=Math.min((width-24)/Math.max(1,maxX-minX),(height-24)/Math.max(1,maxY-minY));
    const x0=(width-(maxX-minX)*scale)/2,y0=(height-(maxY-minY)*scale)/2;
    ctx.save();ctx.lineWidth=.55;
    for(const tri of mesh.triangles){
      const p=[tri.a,tri.b,tri.c].map(project);
      ctx.beginPath();p.forEach((v,j)=>{const x=x0+(v.x-minX)*scale,y=y0+(v.y-minY)*scale;j?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.closePath();
      ctx.fillStyle=tri.kind==='wall'?'rgba(104,133,151,.82)':'rgba(83,151,184,.45)';ctx.strokeStyle='rgba(200,220,232,.65)';ctx.fill();ctx.stroke();
    }
    ctx.restore();return {triangles:mesh.triangles.length};
  }
  return {createDraft,isFresh,applyDraft,reviseDocument,drawFlat,buildFoldedMesh,drawFolded};
});

