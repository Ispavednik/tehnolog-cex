const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],end=script.lastIndexOf('})();');
script=script.slice(0,end)+`globalThis.test={get state(){return state},set state(v){state=v},aiConfig,createDefaultState,restoreProject,computeCurrentProject,faceGeometry,featureContour,faceFeatureError,flatFeatureMarks,faceMesh,render3DCanvas,renderSection2D,renderFlatSvg,renderFlatValues,bindFaceEvents,renderFacePanel,bindSketchEvents,sketchEditor,selectSketchProfile,selectSketchTool,addSketchPoint,agentBase,evaluateAgentActions,applyAgentActions,machineCapable,bendOrderFor,compareMachineVariants,setDimensionMode,plateOutlineGeometry,plateFace,plateWithOutline,closeSketchPlate,commitPlateOutline,buildSegmentInputs,validateAgentArgs,computePanel,triangulateOutline,flatFeatureMarks,foldFactors,getProjectSnapshotForAi,plateDxf,scanSpatialTrajectory,spatialPoseCollision,positiveSpatialOverlap,spatialPrism,scanTrajectory,collisionSignature,trajectoryText};syncInputsFromState=()=>{};renderAll=()=>{};showToast=m=>globalThis.toast=m;persistWorkspace=()=>true;`+script.slice(end);
const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',hidden:false,handlers:{},dataset:{},addEventListener(n,fn){this.handlers[n]=fn;},classList:{toggle(){}},setAttribute(){},setPointerCapture(){}});return nodes.get(id)};
const ctx={console,document:{readyState:'loading',addEventListener(){},getElementById:el,querySelector:el,querySelectorAll(){return[];}},window:{confirm:()=>true,addEventListener(){},localStorage:{getItem(){return null;}},TechnoDrawing:require('../www/project-drawing.js')}};
vm.createContext(ctx);vm.runInContext(script,ctx);const a=ctx.test,j=x=>JSON.parse(JSON.stringify(x)),t=(tool,args={})=>({tool,args});



const t0=1.5,R=2.5,K=.4;
const frame=(x,y,z)=>[{x,y,z},{x:x+10,y,z},{x:x+10,y:y+10,z},{x,y:y+10,z}],cube=(x,y,z)=>a.spatialPrism(frame(x,y,z),frame(x,y,z+10));
assert(a.positiveSpatialOverlap(cube(0,0,0),cube(9,9,9)));
assert(!a.positiveSpatialOverlap(cube(0,0,0),cube(10,0,0)));
assert(!a.positiveSpatialOverlap(cube(0,0,0),cube(1,1,11)));
const f=(edge,angle,dir=1)=>({edge,height:80,angle,dir,insetStart:2,insetEnd:2});
const plate={L:100,W:60,flanges:[f(1,150),f(3,150)]};
let fp=a.computePanel(plate,[],t0,R,K,'outer');assert(fp.valid,fp.invalidReason);
assert(!a.spatialPoseCollision(fp,t0,K,[0,0]).hit);
assert(!a.spatialPoseCollision(fp,t0,K,[1,0]).hit);
assert(a.spatialPoseCollision(fp,t0,K,[1,1]).hit);
let hit=a.scanSpatialTrajectory(fp,t0,K,[0,1]);assert(hit.hit);assert.equal(hit.stage,1);assert.deepEqual(j(hit.pair),['edge1','edge3']);assert(hit.pct>50&&hit.pct<=100);assert(a.trajectoryText(hit).includes('Перекрытие'));
let reverse=a.scanSpatialTrajectory(fp,t0,K,[1,0]);assert(reverse.hit);assert.equal(reverse.idx,0);
let safe=a.computePanel({...plate,flanges:[f(1,90),f(3,90)]},[],t0,R,K,'outer');assert(safe.valid);let result=a.scanSpatialTrajectory(safe,t0,K,[0,1]);assert(!result.hit&&!result.unknown);assert.equal(result.steps,38);
safe=a.computePanel({...plate,flanges:[f(1,150),f(3,150,-1)]},[],t0,R,K,'outer');assert(safe.valid);assert(!a.scanSpatialTrajectory(safe,t0,K,[0,1]).hit);
assert(a.scanSpatialTrajectory(safe,t0,K,[0,0]).unknown);
a.state=a.createDefaultState();a.state.profile='BOX';a.state.box={L:153,W:150,H:10,cornerInset:2};a.state.thickness=t0;a.state.radius=R;a.state.manualK=K;a.state.kMode='manual';
fp=a.computeCurrentProject();assert(fp.valid);result=a.scanTrajectory(fp,t0);assert(result.spatial&&!result.hit);
const sig=a.collisionSignature(fp);a.state.box.H=14;assert.notEqual(a.collisionSignature(a.computeCurrentProject()),sig);
a.state.aiEnabled=true;a.aiConfig.applyMode='auto';assert(a.applyAgentActions([t('scan_trajectory')],false,a.agentBase()));
console.log('PASS: solid prism overlap/touching, opposed flanges collision, reverse order, safe 90°/opposite direction, box, stale result and agent');
