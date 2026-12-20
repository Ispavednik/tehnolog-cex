(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./drawing-cad.js'),require('../cad/sheet-core.js'));
  else root.SlesarAndroidCAD=factory(root.SlesarDrawingCAD,root.SlesarSheetCore);
})(typeof globalThis!=='undefined'?globalThis:this,function(B,CAD){
'use strict';
const command='Построй CAD-предпросмотр по чертежу.';
const isPreviewRequest=q=>/^построй cad[-‐‑– ]предпросмотр по черт[её]жу[.!]?$/i.test(String(q||'').trim());
const finiteK=k=>typeof k==='number'&&Number.isFinite(k)&&k>=.05&&k<=.8;
const materials=['steel','stainless','aluminum'];
function localResolver(project,suggestedK,calibrationMatches){
  const p=JSON.parse(JSON.stringify(project));
  return ({material,thickness,radii})=>{
    const unknown=!materials.includes(material),m=unknown&&materials.includes(p.material)?p.material:unknown?'steel':material;
    const manual=p.kMode==='manual'&&p.kUserSet===true&&finiteK(p.kfactor);
    const used=new Set();
    const k=radii.map(radius=>{
      if(manual&&!p.kCalibration){used.add('ручной K проекта');return p.kfactor;}
      if(manual&&!unknown&&p.kCalibration&&calibrationMatches(p.kCalibration,{material:m,thickness,radius})){
        used.add('подходящая калибровка проекта');return p.kfactor;
      }
      const v=suggestedK(m,thickness,radius).k;
      if(!finiteK(v))throw Error('Некорректный локальный K');
      used.add('расчётный справочник');return v;
    });
    const source=[...used].join(' + ')||'гибов нет';
    return {k,kSource:source+(unknown&&used.has('расчётный справочник')?'; материал не распознан, для оценки '+m:'')};
  };
}
async function preview({photoDataUrl,evidence=null,complete,resolveK,signal,isCurrent}){
  if(!B||!CAD)throw Error('CAD-модули не загружены');
  if(typeof complete!=='function'||typeof resolveK!=='function')throw Error('Нужен провайдер и локальный расчёт K');
  if(typeof isCurrent!=='function')throw Error('Нужна проверка актуальности проекта');
  const check=()=>{
    if(signal?.aborted)throw Error('Запрос остановлен');
    if(!isCurrent())throw Error('Проект, чертёж или настройки ИИ изменились. Повторите построение.');
  };
  check();
  const result=await B.requestCandidate({photoDataUrl,evidence,signal,
    complete:async(q,options)=>{check();const raw=await complete(q,options);check();return raw;},
    resolveK:async(r)=>{check();return resolveK(r);}
  });
  check();
  return result;
}
function svgFit(points,w=320,h=160){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const [x,y] of points){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
  const scale=Math.min((w-24)/Math.max(1,x1-x0),(h-24)/Math.max(1,y1-y0));
  return ([x,y])=>[(w/2+(x-(x0+x1)/2)*scale).toFixed(2),(h/2+(y-(y0+y1)/2)*scale).toFixed(2)];
}
const path=(p,fit)=>'M'+p.map(v=>fit(v).join(',')).join('L')+'Z';
const svg=(content,title)=>'<svg viewBox="0 0 320 160" width="100%" role="img" aria-label="'+title+'">'+content+'</svg>';
function visual(result,fractions){
  const p=result.prepared,foldFractions=fractions===undefined?p.bendLines.map(()=>1):fractions;
  if(!Array.isArray(foldFractions)||foldFractions.length!==p.bendLines.length||!foldFractions.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1))throw Error('Invalid CAD fold fractions');
  const rings=[p.blank.outer,...p.blank.holes].map(r=>r.map(v=>[v.u,v.v])),fit=svgFit(rings[0]);
  const flat=svg('<path d="'+rings.map(r=>path(r,fit)).join('')+'" fill="#236d87" stroke="#91e0ed" fill-rule="evenodd"/>'+
    p.bendLines.flatMap(l=>l.intervals.map(([a,b])=>'<path d="M'+fit([l.u,a]).join(',')+'L'+fit([l.u,b]).join(',')+'" stroke="#ffba56" stroke-dasharray="4 3"/>')).join(''),'Развёртка');
  // Keep the inline phone preview bounded. Never discard parts of the mesh.
  if(p.flat.cells.length>2500)return {flat,fold:'',limited:true};
  const mesh=CAD.buildMesh(p,foldFractions);
  if(mesh.triangles.length>12000)return {flat,fold:'',limited:true};
  const ca=Math.cos(.72),sa=Math.sin(.72),cl=Math.cos(.57),sl=Math.sin(.57);
  const rotate=([x,y,z])=>{const a=x*ca-y*sa,b=x*sa+y*ca;return [a,b*sl-z*cl,b*cl+z*sl];};
  const tris=mesh.triangles.map(t=>({kind:t.kind,pts:[t.a,t.b,t.c].map(rotate)}));
  const project=svgFit(tris.flatMap(t=>t.pts));
  tris.forEach(t=>{t.depth=t.pts.reduce((s,p)=>s+p[2],0)/3;});
  tris.sort((a,b)=>a.depth-b.depth);
  const fold=svg(tris.map(t=>{const fill=t.kind==='top'?'#60b8d1':t.kind==='bottom'?'#3885a0':'#27566c';return '<path fill="'+fill+'" stroke="'+fill+'" stroke-width=".3" d="'+path(t.pts,project)+'"/>';}).join(''),'3D-макет');
  return {flat,fold,limited:false};
}
function describe(r){
  const s=r.summary,p=r.prepared.plan,bends=p.zones.filter(z=>z.kind==='bend'),straight=p.zones.filter(z=>z.kind==='straight');
  const fields=Object.fromEntries([['material',r.material],['thickness',p.t],['blank.outer',s.flatLength.toFixed(2)+' × '+s.flatWidth.toFixed(2)+' мм'],...straight.map(z=>['straight.'+z.i,(z.end-z.start).toFixed(2)+' мм']),...bends.flatMap(z=>[['bend.'+z.i+'.radius',z.r+' мм'],['bend.'+z.i+'.angle',(z.alpha*180/Math.PI).toFixed(1)+'°'],['bend.'+z.i+'.dir',z.dir===1?'↻':'↺']])]);
  return ['Предварительная CAD-модель · '+s.flatLength.toFixed(2)+' × '+s.flatWidth.toFixed(2)+' мм · гибов '+s.bendCount+' · закрытых вырезов '+s.cutoutCount,
    'Толщина: '+p.t+' мм; K: '+(bends.map(z=>z.k.toFixed(4)).join(' / ')||'не требуется')+' ('+r.kSource+').',
    ...r.uncertainties.map(x=>'Уточнить '+x.field+(Object.hasOwn(fields,x.field)?' = '+fields[x.field]:'')+': '+x.reason),
    ...r.missing.map(x=>'Не определено: '+x),...r.unsupported.map(x=>'Не поддерживается: '+x),
    ...r.conflicts.map(x=>x.kind==='bend_count'?'Противоречие: распознано гибов '+x.observed+', предложено '+x.proposed:'Противоречие: порядок гибов не совпадает'),
    ...(r.warnings.length?['Контур не подтверждён независимым распознаванием секции.']:[]),
    'Предпросмотр доступен в текущем сеансе. Геометрия проекта не изменена.'].join('\n');
}
return {command,isPreviewRequest,localResolver,preview,visual,describe};
});
