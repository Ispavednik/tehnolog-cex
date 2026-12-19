const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],end=script.lastIndexOf('})();');
script=script.slice(0,end)+`globalThis.test={get state(){return state},set state(v){state=v},aiConfig,createDefaultState,restoreProject,computeCurrentProject,faceGeometry,featureContour,faceFeatureError,flatFeatureMarks,faceMesh,render3DCanvas,renderSection2D,renderFlatSvg,renderFlatValues,bindFaceEvents,renderFacePanel,bindSketchEvents,sketchEditor,selectSketchProfile,selectSketchTool,addSketchPoint,agentBase,evaluateAgentActions,applyAgentActions,machineCapable,bendOrderFor,compareMachineVariants,setDimensionMode,plateOutlineGeometry,plateFace,plateWithOutline,closeSketchPlate,commitPlateOutline,buildSegmentInputs,validateAgentArgs,boxBendSection,boxBendMesh,plateDxf};syncInputsFromState=()=>{};renderAll=()=>{};showToast=m=>globalThis.toast=m;persistWorkspace=()=>true;`+script.slice(end);
const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',hidden:false,handlers:{},dataset:{},addEventListener(n,fn){this.handlers[n]=fn;},classList:{toggle(){}},setAttribute(){},setPointerCapture(){}});return nodes.get(id)};
const ctx={console,document:{readyState:'loading',addEventListener(){},getElementById:el,querySelector:el,querySelectorAll(){return[];}},window:{confirm:()=>true,addEventListener(){},localStorage:{getItem(){return null;}},TechnoDrawing:require('../www/project-drawing.js')}};
vm.createContext(ctx);vm.runInContext(script,ctx);const a=ctx.test,j=x=>JSON.parse(JSON.stringify(x)),t=(tool,args={})=>({tool,args});


const near=(x,y)=>assert(Math.abs(x-y)<1e-7,x+' != '+y);
const R=2.5,K=.4,t0=1.5,ba=Math.PI/2*(R+K*t0);
for(const f of [0,1e-10,.1,.5,1]){
 const s=a.boxBendSection(ba,t0,K,f),p=s.points;
 near(p[0].mid.y,0);near(p[0].inner.y,-t0/2);near(p[0].outer.y,t0/2);
 for(const q of p)near(Math.hypot(q.outer.d-q.inner.d,q.outer.y-q.inner.y),t0);
 if(f){near(s.neutralRadius*s.angle,ba);near(s.outerRadius-s.innerRadius,t0);}
 else {near(p.at(-1).mid.d,ba);near(p.at(-1).mid.y,0);}
 if(f===1){near(s.innerRadius,R);near(s.outerRadius,R+t0);near(p.at(-1).mid.d,R+t0/2);near(p.at(-1).mid.y,-(R+t0/2));}
 const mesh=a.boxBendMesh(s,{x:0,z:0,nx:0,nz:1,ux:1,uz:0,half:50},false);
 assert.equal(mesh.length,96);assert(mesh.every(q=>q.v.length===4&&q.v.every(v=>[v.x,v.y,v.z].every(Number.isFinite))));
}
a.state=a.createDefaultState();a.state.profile='PLATE';a.state.plate={L:100,W:80};a.state.faceFeatures=[{kind:'hole',x:20,y:15,d:8},{kind:'slot',x:50,y:20,d:6,length:20,axis:'x'},{kind:'slot',x:80,y:50,d:4,length:16,axis:'y'}];
let fp=a.computeCurrentProject();assert(fp.valid);let svg=a.renderSection2D(fp);assert(/<circle[^>]+data-face-cut="0"/.test(svg));assert(/<rect[^>]+rx="[^"]+"[^>]+data-face-cut="1"/.test(svg));assert(/<rect[^>]+rx="[^"]+"[^>]+data-face-cut="2"/.test(svg));
const dxf=a.plateDxf(fp);assert(dxf.includes('$INSUNITS\n70\n4'));assert(dxf.includes('LWPOLYLINE'));assert.equal((dxf.match(/42\n1\n/g)||[]).length,4);
if(process.env.DXF_FIXTURE)fs.writeFileSync(process.env.DXF_FIXTURE,dxf);
a.state.plate=a.plateWithOutline({kind:'circle',diameter:100});a.state.faceFeatures=[];fp=a.computeCurrentProject();assert.equal((a.plateDxf(fp).match(/0\nCIRCLE\n/g)||[]).length,1);
a.state.plate=a.plateWithOutline({kind:'polygon',points:[{x:0,y:0},{x:100,y:0},{x:20,y:70}]});assert(a.plateDxf(a.computeCurrentProject()).includes('90\n3\n70\n1'));
a.state.faceFeatures=[{kind:'hole',x:99,y:69,d:6}];assert.throws(()=>a.plateDxf(a.computeCurrentProject()));
a.state.profile='BOX';assert.throws(()=>a.plateDxf(a.computeCurrentProject()));
console.log('PASS: neutral length and thickness, radii, analytic SVG cutouts, exact closed plate DXF, invalid/box export blocked');
