const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],end=script.lastIndexOf('})();');
script=script.slice(0,end)+`globalThis.test={get state(){return state},set state(v){state=v},aiConfig,createDefaultState,restoreProject,computeCurrentProject,faceGeometry,featureContour,faceFeatureError,flatFeatureMarks,faceMesh,render3DCanvas,renderSection2D,renderFlatSvg,renderFlatValues,bindFaceEvents,renderFacePanel,bindSketchEvents,sketchEditor,selectSketchProfile,selectSketchTool,addSketchPoint,agentBase,evaluateAgentActions,applyAgentActions,machineCapable,bendOrderFor,compareMachineVariants,setDimensionMode,plateOutlineGeometry,plateFace,plateWithOutline,closeSketchPlate,commitPlateOutline,buildSegmentInputs,validateAgentArgs,computePanel,triangulateOutline,flatFeatureMarks,foldFactors,getProjectSnapshotForAi,plateDxf,scanSpatialTrajectory,spatialPoseCollision,positiveSpatialOverlap,spatialPrism,scanTrajectory,collisionSignature,trajectoryText,spatialMachineCheck,machinePose,defaultMachine,scanMachineOrder,machineCapable,panelBaseReach,compareMachineVariants};syncInputsFromState=()=>{};renderAll=()=>{};showToast=m=>globalThis.toast=m;persistWorkspace=()=>true;`+script.slice(end);
const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',hidden:false,handlers:{},dataset:{},addEventListener(n,fn){this.handlers[n]=fn;},classList:{toggle(){}},setAttribute(){},setPointerCapture(){}});return nodes.get(id)};
const ctx={console,document:{readyState:'loading',addEventListener(){},getElementById:el,querySelector:el,querySelectorAll(){return[];}},window:{confirm:()=>true,addEventListener(){},localStorage:{getItem(){return null;}},TechnoDrawing:require('../www/project-drawing.js')}};
vm.createContext(ctx);vm.runInContext(script,ctx);const a=ctx.test,j=x=>JSON.parse(JSON.stringify(x)),t=(tool,args={})=>({tool,args});




const t0=1.5,R=2.5,K=.4;
a.state=a.createDefaultState();a.state.thickness=t0;a.state.radius=R;a.state.manualK=K;a.state.kMode='manual';a.state.profile='PLATE';
const f=(edge,height,angle=90,dir=1)=>({edge,height,angle,dir,insetStart:2,insetEnd:2});
a.state.plate={L:100,W:80,flanges:[f(1,20),f(2,25),f(3,30)]};
let fp=a.computeCurrentProject();assert(fp.valid,fp.invalidReason);assert(a.machineCapable(fp));assert(Math.abs(a.panelBaseReach(fp,0)-80)<1e-7);assert(Math.abs(a.panelBaseReach(fp,1)-100)<1e-7);
const m=a.defaultMachine(),pose=a.machinePose(fp,t0,m,[1],0,.5,80);assert(pose&&pose.panelSection);assert(Array.isArray(pose.spatialHits));assert.equal(typeof pose.spatialSupport,'boolean');
const side=a.machinePose(fp,t0,{...m,throat:80},[0,1],2,.25,80);
assert(side.spatialHits.some(h=>h.face==='edge2'&&h.tool==='punch'),'side flange punch collision');
assert(!side.hits.some(h=>h.tool.kind==='punch'),'not seen in central section');
const variants=a.compareMachineVariants(fp,t0,m,80,[]);assert(variants.length>=2&&variants.every(v=>v.result.operations.length>0));assert(a.scanMachineOrder(fp,t0,{...m,length:5},[0,1,2],80).hit);
a.state.profile='BOX';a.state.box={L:153,W:150,H:20,cornerInset:2};fp=a.computeCurrentProject();assert(fp.valid);const q=a.machinePose(fp,t0,m,[2],0,.5,80);assert(q.boxSection&&Array.isArray(q.spatialHits));
a.state.aiEnabled=true;a.aiConfig.applyMode='auto';assert(a.evaluateAgentActions([t('compare_bend_orders')]).results);
console.log('PASS: spatial modeled press, panel cross-section, side-wall contact, tool width, variants and box');
