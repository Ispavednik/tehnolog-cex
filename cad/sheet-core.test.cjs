'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const C=require('./sheet-core.js');
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
const spec={thickness:6,k:.4,straights:[25,25,58,30],bends:[{radius:12,angle:90,dir:1},{radius:12,angle:90,dir:-1},{radius:12,angle:90,dir:-1}]};
// Illustrative geometry (not a calibrated drawing): variable width, a rounded
// open slot, two holes, 3 bends. Vary width inside a bend zone on purpose.
function fixture(){
 const {length:L,zones}=C.schedule(spec);
 const step=zones[3].start+zones[3].ba*.5;
 const slotEnd=47,r=7,arc=Array.from({length:17},(_,i)=>{
   const a=-Math.PI/2+Math.PI*i/16;return {u:slotEnd+r*Math.cos(a),v:27.5+r*Math.sin(a)};
 });
 const outer=[{u:0,v:10},...C.arc(step-6,4,6,90,-90),{u:step,v:0},{u:L,v:0},{u:L,v:55},{u:step,v:55},...C.arc(step-6,51,6,0,-90),{u:0,v:45},{u:0,v:34.5},...arc.slice().reverse(),{u:0,v:20.5}];
 const holes=[C.circle(zones[4].start+15,27.5,6),C.circle(zones[4].start+40,27.5,6)];
 return {outer,holes};
}
test('3-bend variable-width blank, open fork and 2 holes retain correct flat area',()=>{
 const blank=fixture(),p=C.prepare(blank,spec);
 near(p.flat.area,Math.abs(C.area(blank.outer))-blank.holes.reduce((s,h)=>s+Math.abs(C.area(h)),0),1e-5);
 assert.equal(p.bendLines.length,3);
 assert.equal(p.bendLines[0].intervals.length,2); // slot crosses first bend
 assert.equal(p.bendLines[1].intervals.length,1);
 assert.equal(p.blank.holes.length,2);
 assert.equal(p.blank.width,55);
});
test('flat and intermediate/final fold preserve mesh holes and parameter correspondence',()=>{
 const p=C.prepare(fixture(),spec);
 for(const fractions of [[0,0,0],[.25,.5,.8],[1,1,1]]){
   const mesh=C.buildMesh(p,fractions);
   near(mesh.flatArea,p.blank.netArea,1e-5);
   assert.ok(mesh.triangles.some(t=>t.kind==='wall'));
   assert.ok(mesh.triangles.every(t=>[...t.a,...t.b,...t.c].every(Number.isFinite)));
   assert.equal(mesh.collisionChecked,false);
   const map=C.foldMap(p.plan,fractions);
   const h=p.blank.holes[0][0],a=map(h.u,h.v,3),b=map(h.u,h.v,-3);
   near(Math.hypot(...a.map((v,i)=>v-b[i])),6);
   const holePts=p.blank.holes[0].map(h=>map(h.u,h.v,3));
   for(const q of holePts)assert.ok(mesh.triangles.some(t=>t.kind==='wall'&&[t.a,t.b,t.c].some(v=>Math.hypot(...v.map((x,i)=>x-q[i]))<1e-6)));
 }
 const flat=C.foldMap(p.plan,[0,0,0]);near(flat(p.plan.length,0,0)[0],p.plan.length);
 assert.ok(Math.abs(C.foldMap(p.plan,[1,1,1])(p.plan.length,0,0)[2])>1);
});
test('bends honour independent radii, continuous seam and full-fold physical radius',()=>{
 const p=C.schedule({thickness:2,k:.4,straights:[18,25,35],bends:[{radius:2,angle:90,dir:1},{radius:4,angle:45,dir:-1}]});
 const map=C.foldMap(p,[1,1]);
 for(const zone of p.zones.filter(z=>z.kind==='bend')){
   const a=map(zone.start,0),b=map(zone.end,0);
   near(Math.hypot(...a.map((v,i)=>v-b[i])),2*(zone.r+1)*Math.sin(zone.alpha/2),1e-6);
   const c=map(zone.end+1e-6,0);
   assert.ok(Math.hypot(...b.map((v,i)=>v-c[i]))<2e-6);
 }
});
test('invalid or overlapping features, geometry and incompatible length are rejected',()=>{
 const b=fixture();assert.throws(()=>C.prepare({...b,holes:[C.circle(1,10,6)]},spec),/Hole/);
 assert.throws(()=>C.prepare({...b,holes:[b.holes[0],b.holes[0]]},spec),/overlap/);
 assert.throws(()=>C.prepare({outer:[{u:0,v:0},{u:10,v:10},{u:0,v:10},{u:10,v:0}],holes:[]},spec));
 assert.throws(()=>C.prepare(b,{...spec,straights:[26,25,58,30]}),/length/);
 assert.throws(()=>C.buildMesh(C.prepare(b,spec),[1,1,2]),/fractions/);
});
test('flat top mesh exactly covers material rather than filling slots and holes',()=>{
 const p=C.prepare(fixture(),spec),m=C.buildMesh(p,[0,0,0]);
 const top=m.triangles.filter(t=>t.kind==='top');
 const area=top.reduce((s,{a,b,c})=>s+Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2,0);
 near(area,p.blank.netArea,1e-5);
 const inTriangle=(x,y,{a,b,c})=>{
   const sides=[[a,b],[b,c],[c,a]].map(([p,q])=>(q[0]-p[0])*(y-p[1])-(q[1]-p[1])*(x-p[0]));
   return sides.every(v=>v>=-1e-8)||sides.every(v=>v<=1e-8);
 };
 const u=p.plan.zones[4].start+15;
 assert.ok(!top.some(t=>inTriangle(u,27.5,t)));
 assert.ok(!top.some(t=>inTriangle(10,27.5,t)));
 assert.ok(top.some(t=>inTriangle(10,15,t)));
});

test('rounded transitions and open slot arcs respect declared chord tolerance',()=>{
 const r=6,tol=.01,pts=C.arc(20,10,r,90,-90,tol);
 near(pts[0].u,20);near(pts[0].v,16);near(pts.at(-1).u,26);near(pts.at(-1).v,10);
 for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];assert.ok(r-Math.hypot((a.u+b.u)/2-20,(a.v+b.v)/2-10)<=tol+1e-8);}
 assert.throws(()=>C.arc(0,0,6,0,1000));
});
test('local K may vary per bend without changing full-fold inside radii',()=>{
 const p=C.schedule({thickness:2,k:[.31,.45],straights:[15,20,25],bends:[{radius:2,angle:90,dir:1},{radius:5,angle:90,dir:-1}]});
 const bs=p.zones.filter(z=>z.kind==='bend');
 near(bs[0].ba,(2+.31*2)*Math.PI/2);near(bs[1].ba,(5+.45*2)*Math.PI/2);
 const f=C.foldMap(p,[1,1]);
 for(const z of bs){const a=f(z.start,0),b=f(z.end,0);near(Math.hypot(...a.map((x,i)=>x-b[i])),Math.SQRT2*(z.r+1),1e-6);}
 assert.throws(()=>C.schedule({thickness:2,k:[.2],straights:[15,20,25],bends:[{radius:2,angle:90,dir:1},{radius:5,angle:90,dir:-1}]}));
});
