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
    const next={...state};if(!syncProject(next,document))fail('Не удалось загрузить геометрию в проект');return next;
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
  // The confirmed document is the authoritative geometry of the current project.
  function projectGeometry(document){
    const p=document?.prepared;if(document?.schema!=='slesar.sheet-cad-document/1'||!p?.blank||!Array.isArray(p.plan?.zones)||!Array.isArray(p.bendLines)||!Array.isArray(p.blank.holes)||!Number.isFinite(p.blank.length)||!Number.isFinite(p.blank.width)||!Number.isFinite(p.plan.t))return null;
    const bends=p.plan.zones.filter(z=>z.kind==='bend');
    return {kind:'drawing',valid:true,prepared:p,document,flatLength:p.blank.length,flatY:p.blank.width,bendCount:bends.length,bendLines:p.bendLines.map(z=>z.u),angles:bends.map(z=>z.alpha*180/Math.PI),dirs:bends.map(z=>z.dir),netArea:p.blank.netArea,breakdown:'Развёртка '+p.blank.length.toFixed(2)+' × '+p.blank.width.toFixed(2)+' мм · гибов '+bends.length+' · вырезов '+p.blank.holes.length,tool:{ok:false,name:'Проверка',reason:'Предварительная деталь: оснастка и столкновения не проверены.'}};
  }
  function syncProject(project,document){
    if(!projectGeometry(document))return false;
    const p=document.prepared,b=p.plan.zones.find(z=>z.kind==='bend'),k=Array.isArray(p.plan.k)?p.plan.k[0]:p.plan.k;
    Object.assign(project,{sheetCadDocument:document,profile:'CUSTOM',custom:[],faceFeatures:[],sketchPrimitive:null,thickness:p.plan.t,radius:b?.r??0,partWidth:p.blank.width,kfactor:k,manualK:k,kMode:'manual',kUserSet:false,kCalibration:null});
    if(['steel','stainless','aluminum'].includes(document.material))project.material=document.material;
    delete project.cadWorkspace;
    return true;
  }
  function sectionSvg(prepared){
    const p=prepared.plan,count=p.zones.filter(z=>z.kind==='bend').length,map=CAD.foldMap(p,Array(count).fill(1));
    const us=p.zones.flatMap(z=>Array.from({length:z.kind==='bend'?25:2},(_,i)=>z.start+(z.end-z.start)*i/(z.kind==='bend'?24:1)));
    const pts=us.map(u=>map(u,0,p.t/2)).concat(us.slice().reverse().map(u=>map(u,0,-p.t/2)));
    const xs=pts.map(v=>v[0]),ys=pts.map(v=>v[2]),loX=Math.min(...xs),loY=Math.min(...ys),w=Math.max(...xs)-loX,h=Math.max(...ys)-loY;
    const scale=Math.min(420/Math.max(1,w),235/Math.max(1,h)),ox=(520-w*scale)/2,oy=(290-h*scale)/2;
    const path=pts.map(v=>(ox+(v[0]-loX)*scale).toFixed(3)+','+(oy+(v[2]-loY)*scale).toFixed(3)).join(' ');
    return '<svg viewBox="0 0 520 320" xmlns="http://www.w3.org/2000/svg"><polygon points="'+path+'" fill="#274353" stroke="#38bdf8" stroke-width="1.5"/><text x="260" y="307" text-anchor="middle" fill="#cbd5e1" font-size="12">Сечение '+w.toFixed(2)+' × '+h.toFixed(2)+' мм · t='+p.t+' мм</text></svg>';
  }
  function flatSvg(prepared){
    const b=prepared.blank,minV=Math.min(...b.outer.map(p=>p.v)),s=Math.min(440/Math.max(1,b.length),145/Math.max(1,b.width)),ox=(520-b.length*s)/2,oy=(210-b.width*s)/2;
    const xy=p=>[ox+p.u*s,oy+(p.v-minV)*s],ring=ps=>ps.map((p,i)=>(i?'L':'M')+xy(p).join(' ')).join(' ')+'Z';
    const axes=prepared.bendLines.flatMap(z=>z.intervals.map(([a,c])=>'<line x1="'+xy({u:z.u,v:a})[0]+'" y1="'+xy({u:z.u,v:a})[1]+'" x2="'+xy({u:z.u,v:c})[0]+'" y2="'+xy({u:z.u,v:c})[1]+'" stroke="#fbbf24" stroke-dasharray="5 3"/>')).join('');
    return '<svg viewBox="0 0 520 240" xmlns="http://www.w3.org/2000/svg"><path d="'+[b.outer,...b.holes].map(ring).join(' ')+'" fill-rule="evenodd" fill="#274353" stroke="#38bdf8" stroke-width="1.5"/>'+axes+'<text x="260" y="225" text-anchor="middle" fill="#cbd5e1" font-size="12">'+b.length.toFixed(2)+' × '+b.width.toFixed(2)+' мм</text></svg>';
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
  function drawFolded(ctx,mesh,width,height,camera){
    if(!ctx||!mesh||!Array.isArray(mesh.triangles))fail('Нет 3D-сетки');
    ctx.clearRect(0,0,width,height);
    const vertices=mesh.triangles.flatMap(t=>[t.a,t.b,t.c]);
    if(!vertices.length)return {triangles:0};
    const project=p=>{
      if(!camera)return {x:p[0]-p[1]*.45,y:p[2]-p[1]*.35,d:0};
      const c=Math.cos(camera.yaw),s=Math.sin(camera.yaw),a=Math.cos(camera.pitch),b=Math.sin(camera.pitch),x=p[0]*c-p[1]*s,y=p[0]*s+p[1]*c;
      return {x,y:p[2]*a-y*b,d:p[2]*b+y*a};
    };
    const pts=vertices.map(project),minX=Math.min(...pts.map(p=>p.x)),maxX=Math.max(...pts.map(p=>p.x)),minY=Math.min(...pts.map(p=>p.y)),maxY=Math.max(...pts.map(p=>p.y));
    const scale=Math.min((width-24)/Math.max(1,maxX-minX),(height-24)/Math.max(1,maxY-minY))*(camera?.zoom||1);
    const x0=(width-(maxX-minX)*scale)/2,y0=(height-(maxY-minY)*scale)/2;
    ctx.save();ctx.lineWidth=.55;
    const tris=camera?mesh.triangles.slice().sort((a,b)=>[a.a,a.b,a.c].reduce((n,v)=>n+project(v).d,0)-[b.a,b.b,b.c].reduce((n,v)=>n+project(v).d,0)):mesh.triangles;
    for(const tri of tris){
      const p=[tri.a,tri.b,tri.c].map(project);
      ctx.beginPath();p.forEach((v,j)=>{const x=x0+(v.x-minX)*scale,y=y0+(v.y-minY)*scale;j?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.closePath();
      ctx.fillStyle=tri.kind==='wall'?'rgba(104,133,151,.82)':'rgba(83,151,184,.45)';ctx.strokeStyle='rgba(200,220,232,.65)';ctx.fill();ctx.stroke();
    }
    ctx.restore();return {triangles:mesh.triangles.length};
  }
  return {createDraft,isFresh,applyDraft,reviseDocument,projectGeometry,syncProject,sectionSvg,flatSvg,drawFlat,buildFoldedMesh,drawFolded};
});

