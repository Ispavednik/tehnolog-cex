(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.SlesarSheetCore=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
// Independent, dependency-free experimental strip-fold kernel.
// Flat coordinates: u along sheet, v across width (mm). One parallel bend axis
// per bend zone; no assumption of constant width. Contours are polygonal.
const EPS=1e-8;
const isNum=n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=100000;
const fail=m=>{throw new Error(m);};
const cross=(a,b,c)=>(b.u-a.u)*(c.v-a.v)-(b.v-a.v)*(c.u-a.u);
const area=ring=>ring.reduce((s,p,i)=>{const q=ring[(i+1)%ring.length];return s+p.u*q.v-p.v*q.u;},0)/2;
const between=(x,a,b)=>x>=Math.min(a,b)-EPS&&x<=Math.max(a,b)+EPS;
const hit=(a,b,c,d)=>{
  const x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);
  const on=(p,q,r,k)=>Math.abs(k)<=EPS&&between(r.u,p.u,q.u)&&between(r.v,p.v,q.v);
  return (x>EPS&&y< -EPS||x< -EPS&&y>EPS)&&(z>EPS&&w< -EPS||z< -EPS&&w>EPS)||on(a,b,c,x)||on(a,b,d,y)||on(c,d,a,z)||on(c,d,b,w);
};
const inside=(p,ring)=>{let v=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const a=ring[i],b=ring[j];if((a.v>p.v)!==(b.v>p.v)&&p.u<(b.u-a.u)*(p.v-a.v)/(b.v-a.v)+a.u)v=!v;
}return v;};
const edges=ring=>ring.map((a,i)=>[a,ring[(i+1)%ring.length]]);
function validateRing(ring){
  if(!Array.isArray(ring)||ring.length<3||ring.length>256||!ring.every(p=>p&&isNum(p.u)&&isNum(p.v)))fail('Invalid contour coordinates');
  if(Math.abs(area(ring))<=EPS)fail('Degenerate contour');
  const es=edges(ring);
  for(let i=0;i<es.length;i++){
    const [a,b]=es[i];if(Math.hypot(a.u-b.u,a.v-b.v)<=EPS)fail('Duplicate contour vertex');
    const c=es[(i+1)%es.length][1];if(Math.abs(cross(a,b,c))<=EPS&&(b.u-a.u)*(c.u-b.u)+(b.v-a.v)*(c.v-b.v)<0)fail('Contour doubles back');
    for(let j=i+1;j<es.length;j++)if(j!==i+1&&!(i===0&&j===es.length-1)&&hit(a,b,...es[j]))fail('Self intersecting contour');
  }
  return ring.map(p=>({u:p.u,v:p.v}));
}
function orient(ring,positive){return (area(ring)>0)===positive?ring:ring.slice().reverse();}
function touches(a,b){return edges(a).some(e=>edges(b).some(f=>hit(...e,...f)));}
// Circular arc sampled to a stated maximum sagitta, in mm. This is mesh
// input, not an exact analytic CAD curve.
function arc(u,v,r,start,sweep,tolerance=.02){
  if(![u,v,r,start,sweep,tolerance].every(isNum)||r<=0||tolerance<=0||Math.abs(sweep)<=EPS||Math.abs(sweep)>360)fail('Invalid arc');
  const theta=Math.abs(sweep)*Math.PI/180;
  const step=2*Math.acos(Math.max(-1,1-Math.min(tolerance,r)/r));
  const n=Math.max(2,Math.ceil(theta/step));
  if(n>256)fail('Arc mesh complexity limit');
  return Array.from({length:n+1},(_,i)=>{const a=(start+sweep*i/n)*Math.PI/180;return {u:u+r*Math.cos(a),v:v+r*Math.sin(a)};});
}
function circle(u,v,r,n=64){
  if(![u,v,r].every(isNum)||r<=0||!Number.isInteger(n)||n<12||n>128)fail('Invalid circle');
  return Array.from({length:n},(_,i)=>({u:u+r*Math.cos(2*Math.PI*i/n),v:v+r*Math.sin(2*Math.PI*i/n)}));
}
function slot(u,v,width,length,axis='u',n=32){
  if(![u,v,width,length].every(isNum)||width<=0||length<width||!['u','v'].includes(axis)||!Number.isInteger(n)||n<12||n>128)fail('Invalid slot');
  if(Math.abs(length-width)<=EPS)return circle(u,v,width/2,n);
  const r=width/2,h=(length-width)/2,half=Math.max(6,Math.floor(n/2)),out=[];
  const a0=axis==='u'?0:Math.PI/2,ux=Math.cos(a0),uy=Math.sin(a0);
  for(const side of [1,-1])for(let i=0;i<=half;i++){
    const a=a0+(side===1?-Math.PI/2:Math.PI/2)+Math.PI*i/half;
    out.push({u:u+side*h*ux+r*Math.cos(a),v:v+side*h*uy+r*Math.sin(a)});
  }
  return out;
}
// Bounding-box centres and spans are diagnostic approximations, not exact circle fits.
function contourBounds(ring){
  const us=ring.map(p=>p.u),vs=ring.map(p=>p.v);
  return {u0:Math.min(...us),u1:Math.max(...us),v0:Math.min(...vs),v1:Math.max(...vs)};
}
function holeLabel(i,b){
  const n=x=>x.toFixed(1);
  return '#'+(i+1)+' (index='+i+', u='+n((b.u0+b.u1)/2)+', v='+n((b.v0+b.v1)/2)+', size≈'+n(b.u1-b.u0)+'×'+n(b.v1-b.v0)+' mm)';
}
function validateBlank(blank){
  if(!blank||!Array.isArray(blank.holes??[])||(blank.holes??[]).length>64)fail('Invalid blank: maximum 64 holes');
  const outer=orient(validateRing(blank.outer),true),holes=[],bounds=[];
  // 64 standard 64-vertex circles plus a 256-vertex outer contour.
  let vertices=outer.length;
  for(const raw of blank.holes??[]){
    const h=orient(validateRing(raw),false),idx=holes.length,box=contourBounds(h);
    vertices+=h.length;if(vertices>4352)fail('Contour complexity limit');
    if(!inside(h[0],outer)||touches(h,outer))fail('Hole must be strictly inside outer contour; open slots belong in outer contour: '+holeLabel(idx,box));
    for(let pidx=0;pidx<holes.length;pidx++){
      const prev=holes[pidx],pbox=bounds[pidx];
      if(box.u1<pbox.u0-EPS||pbox.u1<box.u0-EPS||box.v1<pbox.v0-EPS||pbox.v1<box.v0-EPS)continue;
      if(touches(h,prev)||inside(h[0],prev)||inside(prev[0],h))fail('Holes overlap or touch: '+holeLabel(idx,box)+' vs '+holeLabel(pidx,pbox));
    }
    holes.push(h);bounds.push(box);
  }
  const length=Math.max(...outer.map(p=>p.u));
  if(Math.abs(Math.min(...outer.map(p=>p.u)))>EPS||length<=EPS)fail('Flat contour must begin at u=0');
  const minV=Math.min(...outer.map(p=>p.v)),maxV=Math.max(...outer.map(p=>p.v));
  return {outer,holes,length,width:maxV-minV,netArea:area(outer)+holes.reduce((s,h)=>s+area(h),0)};
}
function schedule(spec){
  const {thickness:t,k,straights,bends}=spec??{};
  const validK=v=>isNum(v)&&v>=0&&v<=.8;
  if(!isNum(t)||t<=0||!Array.isArray(straights)||!Array.isArray(bends)||!(validK(k)||Array.isArray(k)&&k.length===bends.length&&k.every(validK))||bends.length>12||straights.length!==bends.length+1||!straights.every(s=>isNum(s)&&s>0))fail('Invalid sheet parameters');
  let u=0;const zones=[];
  for(let i=0;i<straights.length;i++){
    zones.push({kind:'straight',i,start:u,end:u+straights[i]});u+=straights[i];
    if(i<bends.length){
      const {radius:r,angle,dir}=bends[i]??{};
      if(!isNum(r)||r<=0||!isNum(angle)||angle<=0||angle>=180||![1,-1].includes(dir))fail('Invalid bend parameters');
      const alpha=angle*Math.PI/180,bendK=Array.isArray(k)?k[i]:k,ba=(r+bendK*t)*alpha;
      if(ba<=EPS)fail('Bend zone too small');
      zones.push({kind:'bend',i,start:u,end:u+ba,alpha,dir,r,ba,k:bendK});u+=ba;
    }
  }
  return {t,k,zones,length:u};
}
const uniq=xs=>xs.slice().sort((a,b)=>a-b).filter((v,i,a)=>!i||v-a[i-1]>EPS);
function slabIntervals(rings,u){
  const crossings=[];
  for(const ring of rings)for(const [a,b] of edges(ring)){
    if((a.u<u&&b.u>u)||(b.u<u&&a.u>u)){
      const vAt=x=>a.v+(b.v-a.v)*(x-a.u)/(b.u-a.u);
      crossings.push({mid:vAt(u),vAt});
    }
  }
  crossings.sort((a,b)=>a.mid-b.mid);
  if(crossings.length%2)fail('Unbalanced contour crossings');
  const out=[];
  for(let i=0;i<crossings.length;i+=2)if(crossings[i+1].mid-crossings[i].mid>EPS)out.push([crossings[i],crossings[i+1]]);
  return out;
}
function flatCells(blank,plan,maxAngleStep=8){
  if(!isNum(maxAngleStep)||maxAngleStep<1||maxAngleStep>20)fail('Invalid mesh resolution');
  if(Math.abs(blank.length-plan.length)>1e-5*Math.max(1,plan.length))
    fail('Flat contour length: контур '+blank.length.toFixed(2)+' мм, расчёт по полкам и гибам '+plan.length.toFixed(2)+' мм, разница '+(blank.length-plan.length).toFixed(2)+' мм. Проверьте полную длину, линию обрыва и справочные размеры.');
  const rings=[blank.outer,...blank.holes];
  let xs=rings.flatMap(r=>r.map(p=>p.u));
  for(const z of plan.zones){
    const n=z.kind==='bend'?Math.ceil(z.alpha*180/Math.PI/maxAngleStep):1;
    for(let i=0;i<=n;i++)xs.push(z.start+(z.end-z.start)*i/n);
  }
  xs=uniq(xs);
  const cells=[];let sum=0;
  for(let i=0;i<xs.length-1;i++){
    const a=xs[i],b=xs[i+1];if(b-a<=EPS)continue;
    const intervals=slabIntervals(rings,(a+b)/2);
    // Every bend and every straight zone must retain material somewhere across
    // its width for this serial-strip model. A disconnected blank is rejected.
    if(!intervals.length)fail('Blank has no material across a strip');
    for(const [lo,hi] of intervals){
      const p=[{u:a,v:lo.vAt(a)},{u:b,v:lo.vAt(b)},{u:b,v:hi.vAt(b)},{u:a,v:hi.vAt(a)}];
      const ar=area(p);if(ar>EPS){cells.push(p);if(cells.length>20000)fail('Mesh complexity limit');sum+=ar;}
    }
  }
  if(cells.length>20000)fail('Mesh complexity limit');
  if(Math.abs(sum-blank.netArea)>1e-6*Math.max(1,blank.netArea))fail('Flat mesh area mismatch');
  return {cells,xs,area:sum};
}
function foldMap(plan,fractions){
  if(!Array.isArray(fractions)||fractions.length!==plan.zones.filter(z=>z.kind==='bend').length||!fractions.every(f=>isNum(f)&&f>=0&&f<=1))fail('Invalid bend fractions');
  let x=0,z=0,theta=0;const zones=[];
  for(const part of plan.zones){
    const f=part.kind==='bend'?fractions[part.i]:0,delta=part.kind==='bend'?part.dir*part.alpha*f:0;
    const start={x,z,theta};
    const len=part.end-part.start;
    // Match existing engine's mid-thickness arc: at zero fold the neutral
    // allowance is straight; at full fold the physical radius is R+t/2.
    const r=delta?len/Math.abs(delta)+(0.5-part.k)*plan.t*f:Infinity;
    const at=(u,v,offset=0)=>{
      const ratio=Math.max(0,Math.min(1,(u-part.start)/len)),a=start.theta+delta*ratio;
      const dx=delta?Math.sign(delta)*r*(Math.sin(a)-Math.sin(start.theta)):len*ratio*Math.cos(a);
      const dz=delta?Math.sign(delta)*r*(Math.cos(start.theta)-Math.cos(a)):len*ratio*Math.sin(a);
      return [start.x+dx-offset*Math.sin(a),v,start.z+dz+offset*Math.cos(a)];
    };
    const end=at(part.end,0);x=end[0];z=end[2];theta+=delta;
    zones.push({...part,at});
  }
  return (u,v,offset=0)=>{
    if(![u,v,offset].every(Number.isFinite)||u< -EPS||u>plan.length+EPS)fail('Point outside flat length');
    const part=zones.find(z=>u<=z.end+EPS)??zones[zones.length-1];return part.at(u,v,offset);
  };
}
function prepare(blank,spec,resolution){
  const b=validateBlank(blank),plan=schedule(spec),flat=flatCells(b,plan,resolution);
  const bendLines=plan.zones.filter(z=>z.kind==='bend').map(z=>{
    const u=(z.start+z.end)/2;
    // Deterministic half-open sample, including axis coincident with vertices.
    const rings=[b.outer,...b.holes];
    const intervals=slabIntervals(rings,u+Math.min(1e-7,z.ba/10000)).map(([a,c])=>[a.vAt(u),c.vAt(u)]);
    return {index:z.i,u,intervals};
  });
  return {blank:b,plan,flat,bendLines};
}
function buildMesh(prepared,fractions){
  const {blank,plan,flat}=prepared,map=foldMap(plan,fractions),triangles=[],half=plan.t/2;
  const tri=(a,b,c,kind)=>{const ab=b.map((x,i)=>x-a[i]),ac=c.map((x,i)=>x-a[i]);if(Math.hypot(ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0])>EPS)triangles.push({a,b,c,kind});};
  const quad=(ps,kind,reverse=false)=>{let [a,b,c,d]=ps;if(reverse)[b,d]=[d,b];tri(a,b,c,kind);tri(a,c,d,kind);};
  for(const p of flat.cells){
    quad(p.map(v=>map(v.u,v.v,half)),'top');
    quad(p.map(v=>map(v.u,v.v,-half)),'bottom',true);
  }
  for(const ring of [blank.outer,...blank.holes])for(const [a,b] of edges(ring)){
    const ts=[0,1];if(Math.abs(a.u-b.u)>EPS)for(const u of flat.xs){const s=(u-a.u)/(b.u-a.u);if(s>EPS&&s<1-EPS)ts.push(s);}
    const cuts=uniq(ts),at=s=>({u:a.u+(b.u-a.u)*s,v:a.v+(b.v-a.v)*s});
    for(let i=0;i<cuts.length-1;i++){
      const p=at(cuts[i]),q=at(cuts[i+1]);
      quad([map(p.u,p.v,-half),map(q.u,q.v,-half),map(q.u,q.v,half),map(p.u,p.v,half)],'wall');
    }
  }
  const collision=selfIntersection(plan,fractions);
  return {triangles,flatArea:flat.area,verticesAreApproximate:true,collisionChecked:false,selfCollision:collision};
}
function polyOverlap2D(a,b,eps=1e-6){
  const bnd=v=>({x0:Math.min(...v.map(p=>p[0])),x1:Math.max(...v.map(p=>p[0])),y0:Math.min(...v.map(p=>p[1])),y1:Math.max(...v.map(p=>p[1]))});
  const ba=bnd(a),bb=bnd(b);
  if(ba.x1<=bb.x0+eps||bb.x1<=ba.x0+eps||ba.y1<=bb.y0+eps||bb.y1<=ba.y0+eps)return false;
  for(const v of [a,b])for(let i=0;i<v.length;i++){
    const p=v[i],q=v[(i+1)%v.length],dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy);
    if(len<eps)continue;
    const nx=-dy/len,ny=dx/len,ap=a.map(r=>r[0]*nx+r[1]*ny),bp=b.map(r=>r[0]*nx+r[1]*ny);
    if(Math.min(Math.max(...ap),Math.max(...bp))-Math.max(Math.min(...ap),Math.min(...bp))<=eps)return false;
  }
  return true;
}
function selfIntersection(plan,fractions){
  const bends=plan.zones.filter(z=>z.kind==='bend');
  const fr=fractions??bends.map(()=>1);
  const map=foldMap(plan,fr),half=plan.t/2,cells=[];
  for(const z of plan.zones){
    const n=z.kind==='bend'?Math.max(2,Math.ceil(z.alpha*180/Math.PI/10)):1;
    for(let i=0;i<n;i++){
      const u0=z.start+(z.end-z.start)*i/n,u1=z.start+(z.end-z.start)*(i+1)/n;
      const p0=map(u0,0,half),p1=map(u1,0,half),q1=map(u1,0,-half),q0=map(u0,0,-half);
      cells.push([[p0[0],p0[2]],[p1[0],p1[2]],[q1[0],q1[2]],[q0[0],q0[2]]]);
    }
  }
  for(let i=0;i<cells.length;i++)for(let j=i+2;j<cells.length;j++){
    if(polyOverlap2D(cells[i],cells[j]))return {cellA:i,cellB:j};
  }
  return null;
}
return {arc,circle,slot,validateBlank,schedule,prepare,buildMesh,foldMap,area,selfIntersection};
});

