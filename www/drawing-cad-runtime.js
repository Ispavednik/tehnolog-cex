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
  async function createDraft({state,evidence=null,complete,resolveK,signal,userText,verificationText,readingText}){
    if(!validState(state))fail('Сначала откройте проект и загрузите исходный чертёж');
    if(typeof complete!=='function'||typeof resolveK!=='function')fail('Не подключён существующий провайдер или локальный K-расчёт');
    const projectId=state.projectId??null,photoDataUrl=state.photoDataUrl,revision=revisionOf(state);
    const draft=await Bridge.requestCandidate({photoDataUrl,evidence,complete,resolveK,signal,userText,verificationText,readingText,projectDefaults:{material:state.material,thickness:Number(state.thickness)}});
    return Object.freeze({schema:'slesar.sheet-draft/1',projectId,revision,photoSha256:draft.photoSha256,
      status:draft.status,needsVerification:draft.needsVerification===true,qualityFlags:draft.qualityFlags||[],prepared:draft.prepared,summary:draft.summary,material:draft.material,
      kSource:draft.kSource,provenance:draft.provenance,uncertainties:draft.uncertainties,
      missing:draft.missing,unsupported:draft.unsupported,conflicts:draft.conflicts,warnings:draft.warnings,
      ...(draft.sectionSpec?{sectionSpec:draft.sectionSpec}:{}),canAutoApply:false,manufacturingVerified:false});
  }
  async function isFresh(state,draft){
    if(!validState(state)||!draft||draft.schema!=='slesar.sheet-draft/1'||(state.projectId??null)!==draft.projectId||revisionOf(state)!==draft.revision)return false;
    try{return await Bridge.hashOriginal(state.photoDataUrl)===draft.photoSha256;}catch(_){return false;}
  }
  async function applyDraft({state,draft,confirmed=false,allowConflict=false}){
    if(confirmed!==true)fail('Нужно явное подтверждение применения черновика');
    if(!await isFresh(state,draft))fail('Проект или исходный чертёж изменился. Постройте черновик заново');
    if(draft.status==='preview_conflict'&&allowConflict!==true)fail('Есть конфликт с независимыми данными чертежа. Исправьте его перед применением');
    const document={schema:'slesar.sheet-cad-document/1',photoSha256:draft.photoSha256,
      material:draft.material,prepared:draft.prepared,summary:draft.summary,kSource:draft.kSource,
      provenance:draft.provenance,uncertainties:draft.uncertainties,missing:draft.missing,
      unsupported:draft.unsupported,conflicts:draft.conflicts,warnings:draft.warnings,...(draft.sectionSpec?{sectionSpec:draft.sectionSpec}:{}),manufacturingVerified:false};
    const next={...state};if(!syncProject(next,document))fail('Не удалось загрузить геометрию в проект');return next;
  }
  function reviseDocument({document,edits}){
    if(!document||document.schema!=='slesar.sheet-cad-document/1'||!document.prepared||!edits||typeof edits!=='object'||Array.isArray(edits))fail('Нет сохранённой CAD-модели или параметров уточнения');
    const allowed=['material','thickness','k','bends','straights','width','holes'];
    if(Object.keys(edits).some(k=>!allowed.includes(k)))fail('Недопустимое поле ручного уточнения');
    const old=document.prepared,oldZones=old.plan?.zones;
    if(!Array.isArray(oldZones)||!old.blank||!Array.isArray(old.blank.outer)||!Array.isArray(old.blank.holes))fail('CAD-модель не поддерживает параметрическое уточнение');
    const originalStraights=oldZones.filter(z=>z.kind==='straight').map(z=>z.end-z.start);
    const straights=edits.straights??originalStraights;
    if(!Array.isArray(straights)||straights.length!==originalStraights.length||!straights.every(v=>Number.isFinite(v)&&v>0&&v<=100000))fail('Проверьте длины прямых участков');
    const bends=oldZones.filter(z=>z.kind==='bend').map(z=>({radius:z.r,angle:z.alpha*180/Math.PI,dir:z.dir}));
    if(straights.length!==bends.length+1)fail('Неполная последовательность гибов');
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
    // Resize a feature-free strip with constant cross-section; translate
    // existing holes and notches rigidly instead of stretching them.
    const holeSpans=old.blank.holes.map(r=>[Math.min(...r.map(p=>p.u)),Math.max(...r.map(p=>p.u))]);
    const outer=old.blank.outer,edges=outer.map((p,i)=>[p,outer[(i+1)%outer.length]]);
    const seams=oldZones.map((a,i)=>{
      const b=nextPlan.zones[i],delta=(b.end-b.start)-(a.end-a.start);
      if(Math.abs(delta)<1e-8)return null;
      if(a.kind==='bend'){
        if(holeSpans.some(([lo,hi])=>lo<a.end-1e-8&&hi>a.start+1e-8))fail('Вырез пересекает изменяемую зону гиба');
        return null;
      }
      const points=[a.start,a.end,...outer.map(p=>p.u),...holeSpans.flat()].filter(u=>u>=a.start&&u<=a.end).sort((x,y)=>x-y);
      const gaps=points.slice(1).map((hi,j)=>[points[j],hi]).filter(([lo,hi])=>{
        if(hi-lo<=Math.max(1e-7,-delta+1e-7))return false;
        const u=(lo+hi)/2;
        if(holeSpans.some(([l,h])=>u>l&&u<h))return false;
        return edges.filter(([p,q])=>u>Math.min(p.u,q.u)&&u<Math.max(p.u,q.u)).every(([p,q])=>Math.abs(p.v-q.v)<1e-8);
      }).sort((x,y)=>(y[1]-y[0])-(x[1]-x[0]));
      if(!gaps.length)fail('Участок '+(a.i+1)+': нет свободного места для изменения длины без деформации вырезов или контура');
      return (gaps[0][0]+gaps[0][1])/2;
    });
    const mapU=u=>{
      const index=oldZones.findIndex((z,i)=>u<=z.end+1e-7&&(u>=z.start-1e-7||i===0));
      if(index<0)fail('Координата контура вне исходной развёртки');
      const a=oldZones[index],b=nextPlan.zones[index],span=a.end-a.start,delta=(b.end-b.start)-span;
      if(a.kind==='straight')return b.start+(u-a.start)+(seams[index]!==null&&u>seams[index]?delta:0);
      const t=span>1e-9?Math.max(0,Math.min(1,(u-a.start)/span)):0;
      return b.start+(b.end-b.start)*t;
    };
    const width=edits.width!==undefined?edits.width:old.blank.width;
    if(!Number.isFinite(width)||width<=0||width>100000)fail('Проверьте ширину детали');
    const isRectOuter=old.blank.outer.length===4&&old.blank.outer.every(p=>(Math.abs(p.u)<1e-6||Math.abs(p.u-old.blank.length)<1e-6)&&(Math.abs(p.v)<1e-6||Math.abs(p.v-old.blank.width)<1e-6));
    if(edits.width!==undefined&&!isRectOuter)fail('Изменение ширины поддерживается для прямоугольной полосы');
    const nextSectionSpec=document.sectionSpec?{...document.sectionSpec,width,holes:(edits.holes!==undefined?edits.holes:document.sectionSpec.holes||[]).map(h=>({...h}))}:null;
    const setbackAt=(i,basis)=>i<0||i>=bends.length||basis==='tangent'?0:(bends[i].radius+(basis==='outer'?thickness:0))*Math.tan(bends[i].angle*Math.PI/360);
    let blank;
    if(isRectOuter&&(nextSectionSpec||edits.holes!==undefined)){
      const holeList=edits.holes!==undefined?edits.holes:(nextSectionSpec?.holes||[]);
      if(!Array.isArray(holeList)||holeList.length>64)fail('Некорректный список отверстий');
      const compiledHoles=holeList.map((h,idx)=>{
        const bases=['outer','inner','tangent'],isSlot=h&&h.kind==='slot';
        if(!h||!Number.isInteger(h.leg)||h.leg<0||h.leg>=straights.length||![h.x,h.y,h.diameter].every(Number.isFinite)||h.diameter<=0||!bases.includes(h.basis))
          fail('Некорректные параметры отверстия '+(idx+1));
        const from=h.from==='end'?'end':'start';
        const y=from==='end'?straights[h.leg]-(h.y-setbackAt(h.leg,h.basis)):h.y-setbackAt(h.leg-1,h.basis);
        const rU=isSlot&&h.axis==='u'?h.length/2:h.diameter/2,rV=isSlot&&h.axis==='v'?h.length/2:h.diameter/2;
        if(y-rU<=0||y+rU>=straights[h.leg]||h.x-rV<=0||h.x+rV>=width)fail('Отверстие '+(idx+1)+' выходит за пределы прямой зоны полки');
        const zone=nextPlan.zones[h.leg*2];
        if(isSlot&&Number.isFinite(h.length)&&h.length>h.diameter&&typeof CAD.slot==='function')return CAD.slot(zone.start+y,h.x,h.diameter,h.length,h.axis==='v'?'v':'u',24);
        return CAD.circle(zone.start+y,h.x,h.diameter/2);
      });
      blank={outer:[{u:0,v:0},{u:nextPlan.length,v:0},{u:nextPlan.length,v:width},{u:0,v:width}],holes:compiledHoles};
    }else{
      const remap=ring=>ring.map(p=>({u:mapU(p.u),v:isRectOuter&&Math.abs(p.v-old.blank.width)<1e-6?width:p.v}));
      const holes=old.blank.holes.map(ring=>ring.map(p=>({u:mapU(p.u),v:p.v})));
      blank={outer:remap(old.blank.outer),holes};
    }
    const prepared=CAD.prepare(blank,{thickness,k,straights,bends});
    const changed=[];
    if(edits.material!==undefined&&material!==document.material)changed.push('material');
    if(edits.thickness!==undefined&&thickness!==old.plan.t)changed.push('thickness');
    if(edits.k!==undefined)changed.push('k');
    if(edits.bends!==undefined)changed.push('bends');
    if(edits.straights!==undefined)changed.push('straights');
    if(edits.width!==undefined&&width!==old.blank.width)changed.push('width');
    if(edits.holes!==undefined)changed.push('holes');
    const manualEdits=[...(document.manualEdits||[]),...changed.map(field=>({field,kind:'manual',source:'Пользовательское уточнение',at:new Date().toISOString()}))];
    return {...document,material,prepared,...(nextSectionSpec?{sectionSpec:nextSectionSpec}:{}),summary:{flatLength:prepared.blank.length,flatWidth:prepared.blank.width,
      flatArea:prepared.blank.netArea,bendCount:bends.length,cutoutCount:prepared.blank.holes.length},
      kSource:edits.k!==undefined?'ручной K пользователя':document.kSource,
      manualEdits,manufacturingVerified:false};
  }
  // The confirmed document is the authoritative geometry of the current project.
  function projectGeometry(document){
    const p=document?.prepared;if(document?.schema!=='slesar.sheet-cad-document/1'||!p?.blank||!Array.isArray(p.plan?.zones)||!Array.isArray(p.bendLines)||!Array.isArray(p.blank.holes)||!Number.isFinite(p.blank.length)||!Number.isFinite(p.blank.width)||!Number.isFinite(p.plan.t))return null;
    const bends=p.plan.zones.filter(z=>z.kind==='bend'),straights=p.plan.zones.filter(z=>z.kind==='straight');
    const selfHit=typeof CAD.selfIntersection==='function'?CAD.selfIntersection(p.plan):null;
    return {kind:'drawing',valid:true,prepared:p,document,flatLength:p.blank.length,flatY:p.blank.width,bendCount:bends.length,bendLines:p.bendLines.map(z=>z.u),tangents:straights.map(z=>z.end-z.start),baList:bends.map(z=>z.ba),radii:bends.map(z=>z.r),ks:bends.map(z=>z.k),angles:bends.map(z=>z.alpha*180/Math.PI),dirs:bends.map(z=>z.dir),netArea:p.blank.netArea,selfCollision:selfHit,breakdown:'Развёртка '+p.blank.length.toFixed(2)+' × '+p.blank.width.toFixed(2)+' мм · гибов '+bends.length+' · вырезов '+p.blank.holes.length,tool:{ok:false,name:'Проверка',reason:selfHit?'Обнаружено самопересечение профиля':'Предварительная деталь: оснастка и столкновения не проверены.'}};
  }
  function syncProject(project,document){
    if(!projectGeometry(document))return false;
    const p=document.prepared,b=p.plan.zones.find(z=>z.kind==='bend'),rawK=Array.isArray(p.plan.k)?p.plan.k[0]:p.plan.k,k=Number.isFinite(rawK)?rawK:(Number.isFinite(project.kfactor)?project.kfactor:.4);
    Object.assign(project,{sheetCadDocument:document,profile:'CUSTOM',custom:[],faceFeatures:[],sketchPrimitive:null,thickness:p.plan.t,radius:b?.r??0,partWidth:p.blank.width,kfactor:k,manualK:k,kMode:'manual',kUserSet:false,kCalibration:null});
    if(['steel','stainless','aluminum'].includes(document.material))project.material=document.material;
    delete project.cadWorkspace;
    return true;
  }
  // Nominal dimensions to the virtual intersections of the selected faces.
  // Canonical CAD straights remain tangent-to-tangent, regardless of display mode.
  function sectionDimensions(prepared,mode='outer'){
    const p=prepared.plan,bends=p.zones.filter(z=>z.kind==='bend');
    const side=mode==='inner'?1:-1;
    const setback=z=>z?(z.r+(mode==='inner'?0:p.t))*Math.tan(z.alpha/2):0;
    return p.zones.filter(z=>z.kind==='straight').map(z=>{
      const left=bends[z.i-1],right=bends[z.i],start=setback(left),end=setback(right);
      return {i:z.i,start,end,extra:start+end,value:z.end-z.start+start+end,
        leftSide:side*((left||right)?.dir||1),rightSide:side*((right||left)?.dir||1)};
    });
  }
  function sectionSvg(prepared,mode='outer'){
    const p=prepared.plan,count=p.zones.filter(z=>z.kind==='bend').length;
    if(count===0&&prepared.blank){
      const b=prepared.blank,minV=Math.min(...b.outer.map(q=>q.v)),L=Math.max(1,b.length),W=Math.max(1,b.width);
      const s=Math.min(340/L,180/W),ox=(470-L*s)/2+10,oy=(270-W*s)/2+16,n=v=>v.toFixed(2);
      const xy=q=>[ox+q.u*s,oy+(q.v-minV)*s],ring=ps=>ps.map((q,i)=>(i?'L':'M')+xy(q).map(n).join(' ')).join(' ')+'Z';
      const x1=ox,x2=ox+L*s,y1=oy,y2=oy+W*s;
      const dimBox=(cx,cy,kind,prefix,val,title)=>'<foreignObject x="'+n(cx-48)+'" y="'+n(cy-17)+'" width="96" height="34"><div xmlns="http://www.w3.org/1999/xhtml" class="cad-imported-dims"><span>'+prefix+'</span><input class="cad-dimension" data-cad-dim="'+kind+'" data-index="0" type="text" inputmode="decimal" aria-label="'+title+'" value="'+n(val).replace('.',',')+'"/></div></foreignObject>';
      const holeCount=Array.isArray(b.holes)?b.holes.length:0;
      return '<svg viewBox="0 0 520 360" xmlns="http://www.w3.org/2000/svg">'+
        '<path d="'+[b.outer,...(b.holes||[])].map(ring).join(' ')+'" fill-rule="evenodd" fill="#274353" stroke="#38bdf8" stroke-width="1.5"/>'+
        '<line x1="'+n(x1)+'" y1="'+n(y2+4)+'" x2="'+n(x1)+'" y2="'+n(y2+22)+'" stroke="#94a3b8" stroke-width="1"/>'+
        '<line x1="'+n(x2)+'" y1="'+n(y2+4)+'" x2="'+n(x2)+'" y2="'+n(y2+22)+'" stroke="#94a3b8" stroke-width="1"/>'+
        '<line x1="'+n(x1)+'" y1="'+n(y2+16)+'" x2="'+n(x2)+'" y2="'+n(y2+16)+'" stroke="#94a3b8" stroke-width="1"/>'+
        dimBox((x1+x2)/2,Math.min(302,y2+36),'length','А',b.length,'Длина пластины мм')+
        '<line x1="'+n(x2+4)+'" y1="'+n(y1)+'" x2="'+n(x2+22)+'" y2="'+n(y1)+'" stroke="#94a3b8" stroke-width="1"/>'+
        '<line x1="'+n(x2+4)+'" y1="'+n(y2)+'" x2="'+n(x2+22)+'" y2="'+n(y2)+'" stroke="#94a3b8" stroke-width="1"/>'+
        '<line x1="'+n(x2+16)+'" y1="'+n(y1)+'" x2="'+n(x2+16)+'" y2="'+n(y2)+'" stroke="#94a3b8" stroke-width="1"/>'+
        dimBox(Math.min(468,x2+66),(y1+y2)/2,'width','B',b.width,'Ширина пластины мм')+
        '<text x="260" y="338" text-anchor="middle" fill="#cbd5e1" font-size="13">Пластина '+n(b.length)+' × '+n(b.width)+' мм · t='+p.t+' мм · вырезов '+holeCount+'</text>'+
        '<text x="260" y="353" text-anchor="middle" fill="#94a3b8" font-size="12">Вид сверху (плоская деталь без гибов)</text></svg>';
    }
    const map=CAD.foldMap(p,Array(count).fill(1));
    const us=p.zones.flatMap(z=>Array.from({length:z.kind==='bend'?25:2},(_,i)=>z.start+(z.end-z.start)*i/(z.kind==='bend'?24:1)));
    const pts=us.map(u=>map(u,0,p.t/2)).concat(us.slice().reverse().map(u=>map(u,0,-p.t/2)));
    const xs=pts.map(v=>v[0]),ys=pts.map(v=>v[2]),loX=Math.min(...xs),loY=Math.min(...ys),w=Math.max(...xs)-loX,h=Math.max(...ys)-loY;
    const scale=Math.min(390/Math.max(1,w),200/Math.max(1,h)),ox=(520-w*scale)/2,oy=(318-h*scale)/2;
    const screen=v=>[ox+(v[0]-loX)*scale,oy+(v[2]-loY)*scale],at=u=>screen(map(u,0));
    const n=v=>v.toFixed(2),path=pts.map(v=>screen(v).map(n).join(',')).join(' ');
    const parts=['<svg viewBox="0 0 520 360" xmlns="http://www.w3.org/2000/svg"><polygon points="'+path+'" fill="#274353" stroke="#38bdf8" stroke-width="1.5"/>'];
    const line=(a,b,color='#94a3b8',dash=false)=>parts.push('<line x1="'+n(a[0])+'" y1="'+n(a[1])+'" x2="'+n(b[0])+'" y2="'+n(b[1])+'" stroke="'+color+'" stroke-width="1"'+(dash?' stroke-dasharray="3 3"':'')+'/>');
    const plus=(a,b,k=1)=>[a[0]+b[0]*k,a[1]+b[1]*k],mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
    const occupied=[],body=pts.map(screen).concat(p.zones.filter(z=>z.kind==='straight').flatMap(z=>Array.from({length:25},(_,i)=>at(z.start+(z.end-z.start)*i/24))));
    function label(anchor,preferred,color,attr,fields){
      const bw=fields.length===2?166:96,bh=34;
      const clamp=q=>[Math.max(bw/2+3,Math.min(517-bw/2,q[0])),Math.max(bh/2+2,Math.min(318-bh/2,q[1]))];
      const candidates=[clamp(preferred)];
      for(let y=bh/2+2;y<=318-bh/2;y+=22)for(let x=bw/2+4;x<=516-bw/2;x+=19)candidates.push([x,y]);
      const distance=q=>Math.hypot(q[0]-preferred[0],q[1]-preferred[1]);
      candidates.sort((a,b)=>distance(a)-distance(b));
      const free=q=>!occupied.some(r=>Math.abs(r.x-q[0])<(r.w+bw)/2+4&&Math.abs(r.y-q[1])<bh+3);
      const clear=q=>!body.some(b=>Math.abs(b[0]-q[0])<bw/2+3&&Math.abs(b[1]-q[1])<bh/2+3);
      const q=candidates.find(v=>free(v)&&clear(v))||candidates.find(free);
      if(!q)return;
      if(Math.hypot(q[0]-anchor[0],q[1]-anchor[1])>20)line(anchor,q,color,true);
      occupied.push({x:q[0],y:q[1],w:bw});
      parts.push('<foreignObject '+attr+' x="'+n(q[0]-bw/2)+'" y="'+n(q[1]-bh/2)+'" width="'+bw+'" height="'+bh+'"><div xmlns="http://www.w3.org/1999/xhtml" class="cad-imported-dims"><span>'+fields[0].prefix+'</span>'+fields.map(f=>'<input class="cad-dimension'+(f.kind==='length'?'':' cad-angle')+'" data-cad-dim="'+f.kind+'" data-index="'+f.index+'" type="text" inputmode="decimal" aria-label="'+f.title+'" value="'+n(f.val).replace('.',',')+'"/>').join(fields.length===2?'<span>° R</span>':'')+'</div></foreignObject>');
    }
    const dims=sectionDimensions(prepared,mode);
    for(const z of p.zones.filter(z=>z.kind==='straight')){
      const a=at(z.start),b=at(z.end),m=mid(a,b),len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const u=[(b[0]-a[0])/len,(b[1]-a[1])/len],v=[-u[1],u[0]];
      const d=dims[z.i],r1=plus(plus(a,u,-d.start*scale),v,d.leftSide*p.t*scale/2),r2=plus(plus(b,u,d.end*scale),v,d.rightSide*p.t*scale/2);
      const dot=(m[0]-260)*v[0]+(m[1]-159)*v[1],sign=mode==='inner'?d.leftSide:(dot<0?-1:1);
      v[0]*=sign;v[1]*=sign;
      const offset=p.t*scale/2+15,aa=plus(r1,v,offset),delta=(r2[0]-r1[0])*v[0]+(r2[1]-r1[1])*v[1],bb=plus(r2,v,offset-delta);
      line(r1,plus(aa,v,4));line(r2,plus(bb,v,4));line(aa,bb);
      const tick=Math.min(5,len/3);
      line(aa,plus(plus(aa,u,tick),v,2.4));line(aa,plus(plus(aa,u,tick),v,-2.4));
      line(bb,plus(plus(bb,u,-tick),v,2.4));line(bb,plus(plus(bb,u,-tick),v,-2.4));
      const c=mid(aa,bb);
      label(c,plus(c,v,19),'#e2e8f0','data-section-straight="'+z.i+'"',[{kind:'length',index:z.i,val:d.value,prefix:'АБВГДЕЖЗИКЛМН'[z.i]||String(z.i+1),title:'Размер полки '+(z.i+1)+' мм'}]);
    }
    for(const z of p.zones.filter(z=>z.kind==='bend')){
      const a=at((z.start+z.end)/2),b=at(z.start),c=at(z.end),m=mid(b,c),d=[a[0]-m[0],a[1]-m[1]],l=Math.hypot(...d);
      const v=l>1e-8?d.map(x=>x/l):[0,-1];
      parts.push('<circle cx="'+n(a[0])+'" cy="'+n(a[1])+'" r="3" fill="#fbbf24"/>');
      const q=plus(a,v,10);
      parts.push('<text data-section-bend="'+z.i+'" x="'+n(q[0])+'" y="'+n(q[1])+'" text-anchor="middle" fill="#fbbf24" font-size="12">'+(z.i+1)+'</text>');
    }
    parts.push('<text x="260" y="338" text-anchor="middle" fill="#cbd5e1" font-size="13">Сечение '+n(w)+' × '+n(h)+' мм · t='+p.t+' мм</text><text x="260" y="353" text-anchor="middle" fill="#94a3b8" font-size="12">'+(mode==='inner'?'Внутренние':'Наружные')+' размеры полок</text></svg>');
    return parts.join('');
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
    const x0=(width-(maxX-minX)*scale)/2+(camera?.panX||0),y0=(height-(maxY-minY)*scale)/2+(camera?.panY||0);
    const vKey=v=>v.map(c=>Math.round(c*1000)).join(',');
    const eKey=(u,v)=>{const ku=vKey(u),kv=vKey(v);return ku<kv?ku+'|'+kv:kv+'|'+ku;};
    const normal=t=>{
      const ux=t.b[0]-t.a[0],uy=t.b[1]-t.a[1],uz=t.b[2]-t.a[2];
      const vx=t.c[0]-t.a[0],vy=t.c[1]-t.a[1],vz=t.c[2]-t.a[2];
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,l=Math.hypot(nx,ny,nz)||1;
      return [nx/l,ny/l,nz/l];
    };
    const edgeMap=new Map(),triInfo=mesh.triangles.map(t=>{
      const n=normal(t),es=[[t.a,t.b],[t.b,t.c],[t.c,t.a]].map(([u,v])=>eKey(u,v));
      const item={t,n,es};
      for(const k of es){let arr=edgeMap.get(k);if(!arr){arr=[];edgeMap.set(k,arr);}arr.push(item);}
      return item;
    });
    const isHardEdge=(k,item)=>{
      const adj=edgeMap.get(k);
      if(!adj||adj.length!==2)return true;
      const o=adj[0]===item?adj[1]:adj[0];
      if(o.t.kind!==item.t.kind)return true;
      const dot=Math.abs(o.n[0]*item.n[0]+o.n[1]*item.n[1]+o.n[2]*item.n[2]);
      return dot<0.94;
    };
    ctx.save();
    const sorted=camera?triInfo.slice().sort((a,b)=>[a.t.a,a.t.b,a.t.c].reduce((n,v)=>n+project(v).d,0)-[b.t.a,b.t.b,b.t.c].reduce((n,v)=>n+project(v).d,0)):triInfo;
    for(const item of sorted){
      const tri=item.t,p=[tri.a,tri.b,tri.c].map(v=>{const q=project(v);return {x:x0+(q.x-minX)*scale,y:y0+(q.y-minY)*scale};});
      const fillCol=tri.kind==='wall'?'rgba(104,133,151,.88)':'rgba(83,151,184,.58)';
      ctx.beginPath();ctx.moveTo(p[0].x,p[0].y);ctx.lineTo(p[1].x,p[1].y);ctx.lineTo(p[2].x,p[2].y);ctx.closePath();
      ctx.fillStyle=fillCol;ctx.strokeStyle=fillCol;ctx.lineWidth=.4;ctx.fill();ctx.stroke();
      ctx.strokeStyle='rgba(206,226,238,.82)';ctx.lineWidth=1;
      for(let j=0;j<3;j++){
        if(!isHardEdge(item.es[j],item))continue;
        const a=p[j],b=p[(j+1)%3];
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
      }
    }
    ctx.restore();return {triangles:mesh.triangles.length};
  }
  return {createDraft,isFresh,applyDraft,reviseDocument,projectGeometry,syncProject,sectionDimensions,sectionSvg,flatSvg,drawFlat,buildFoldedMesh,drawFolded};
});

