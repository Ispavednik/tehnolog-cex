const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],end=script.lastIndexOf('})();');
script=script.slice(0,end)+`globalThis.test={get state(){return state},set state(v){state=v},aiConfig,createDefaultState,restoreProject,computeCurrentProject,faceGeometry,featureContour,faceFeatureError,flatFeatureMarks,faceMesh,render3DCanvas,renderSection2D,renderFlatSvg,renderFlatValues,bindFaceEvents,renderFacePanel,bindSketchEvents,sketchEditor,selectSketchProfile,selectSketchTool,addSketchPoint,agentBase,evaluateAgentActions,applyAgentActions,machineCapable,bendOrderFor,compareMachineVariants,setDimensionMode,boxMachineSection,machineMark,machineSignature,validateAgentArgs};syncInputsFromState=()=>{};renderAll=()=>{};showToast=m=>globalThis.toast=m;persistWorkspace=()=>true;`+script.slice(end);
const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',hidden:false,handlers:{},dataset:{},addEventListener(n,fn){this.handlers[n]=fn;},classList:{toggle(){}},setAttribute(){},setPointerCapture(){}});return nodes.get(id)};
const ctx={console,document:{readyState:'loading',addEventListener(){},getElementById:el,querySelector:el,querySelectorAll(){return[];}},window:{confirm:()=>true,addEventListener(){},localStorage:{getItem(){return null;}},TechnoDrawing:require('../www/project-drawing.js')}};
vm.createContext(ctx);vm.runInContext(script,ctx);const a=ctx.test,j=x=>JSON.parse(JSON.stringify(x)),t=(tool,args={})=>({tool,args});

a.state=a.createDefaultState();a.state.aiEnabled=true;a.aiConfig.applyMode='auto';
const actions=[t('set_profile',{profile:'box'}),t('set_sheet_params',{thickness:1.5,radius:2.5,kfactor:.4,dimMode:'outer'}),t('set_dimensions',{box:{L:153,W:150,heights:[10,15,20,25]}})];
assert(a.applyAgentActions(actions,false,a.agentBase()));
let fp=a.computeCurrentProject();assert(fp.valid);assert.deepEqual(j(fp.flanges),[6,11,16,21]);const near=(x,y)=>assert(Math.abs(x-y)<1e-8,x+' != '+y);
near(fp.flatLength,145+16+21+2*fp.ba);near(fp.flatY,142+6+11+2*fp.ba);
for(let i=0;i<4;i++){const b=a.boxMachineSection(fp,1.5,i);assert(b.section.valid);near(b.section.flatLength,i<2?fp.flatY:fp.flatLength);near(a.machineMark(fp,i),b.section.bendLines[i%2]);}
const items=[{kind:'hole',x:20,y:3,d:2,face:'yNeg'},{kind:'hole',x:20,y:3,d:2,face:'yPos'},{kind:'slot',x:30,y:5,d:4,length:10,axis:'x',face:'xNeg'},{kind:'hole',x:30,y:5,d:4,face:'xPos'},{kind:'hole',x:20,y:3,d:2}];
assert(a.applyAgentActions([t('set_face_features',{items})],false,a.agentBase()));fp=a.computeCurrentProject();assert(fp.valid);assert.equal(Object.keys(fp.faces).length,5);
const marks=a.flatFeatureMarks(fp),by=name=>marks.find(f=>(f.face||'bottom')===name);
near(by('yNeg').y,3);near(by('yPos').y,fp.arms[0]+fp.baseW+fp.ba+3);
near(by('xNeg').x,11);near(by('xNeg').y,fp.arms[0]+30);assert.equal(by('xNeg').axis,'y');
near(by('xPos').x,fp.arms[2]+fp.baseL+fp.ba+5);near(by('bottom').x,fp.arms[2]+20);
const svg=a.renderSection2D(fp);for(const name of ['yNeg','yPos','xNeg','xPos'])assert(svg.includes('data-box-face="'+name+'"'));
assert(a.renderFlatSvg(fp).includes('data-face-cut="4"'));
assert(a.evaluateAgentActions([t('set_face_features',{items:[...items,{...items[0]}]})]).error);
assert(a.evaluateAgentActions([t('set_face_features',{items:[{...items[0],y:6}]})]).error);
assert(!a.validateAgentArgs(t('set_dimensions',{box:{H:12,heights:[10,11,12,13]}})));
const before=j(marks),X=fp.flatLength,Y=fp.flatY;
a.setDimensionMode(a.state,'inner');fp=a.computeCurrentProject();near(fp.flatLength,X);near(fp.flatY,Y);for(let i=0;i<marks.length;i++){near(a.flatFeatureMarks(fp)[i].x,before[i].x);near(a.flatFeatureMarks(fp)[i].y,before[i].y);}
let holes=0;const canvas=el('canvas-3d');canvas.getBoundingClientRect=()=>({width:360,height:260});let paths=0;
canvas.getContext=()=>({setTransform(){},clearRect(){},beginPath(){paths=0;},moveTo(){paths++;},lineTo(){},closePath(){},fill(rule){assert.equal(rule,'evenodd');holes+=Math.max(0,paths-1);},stroke(){}});
a.state.cadMode='3d';a.render3DCanvas(fp);assert.equal(holes,10);
const saved=a.restoreProject(j(a.state));assert.deepEqual(j(saved.box.heights),j(a.state.box.heights));
assert(a.applyAgentActions([t('set_face_features',{items:[]}),t('set_dimensions',{box:{H:10}})],false,a.agentBase()));assert.equal(a.state.box.heights,undefined);assert(a.computeCurrentProject().valid);
assert(a.evaluateAgentActions([t('set_profile',{profile:'PLATE'}),t('set_face_features',{items:[items[0]]})]).error);
console.log('PASS: independent four walls, per-face cutouts, all markings, 3D compound openings, press sections, inner/outer invariance and legacy equal mode');
