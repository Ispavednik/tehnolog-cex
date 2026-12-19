const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],end=script.lastIndexOf('})();');
script=script.slice(0,end)+`globalThis.test={get state(){return state},set state(v){state=v},aiConfig,createDefaultState,restoreProject,computeCurrentProject,faceGeometry,featureContour,faceFeatureError,flatFeatureMarks,faceMesh,render3DCanvas,renderSection2D,renderFlatSvg,renderFlatValues,bindFaceEvents,renderFacePanel,bindSketchEvents,sketchEditor,selectSketchProfile,selectSketchTool,addSketchPoint,agentBase,evaluateAgentActions,applyAgentActions,machineCapable,bendOrderFor,compareMachineVariants,setDimensionMode,boxMachineSection,machineMark,machineSignature,validateAgentArgs,plateDxf,buildSegmentInputs};syncInputsFromState=()=>{};renderAll=()=>{};showToast=m=>globalThis.toast=m;persistWorkspace=()=>true;`+script.slice(end);
const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',hidden:false,handlers:{},dataset:{},addEventListener(n,fn){this.handlers[n]=fn;},classList:{toggle(){}},setAttribute(){},setPointerCapture(){}});return nodes.get(id)};
const ctx={console,document:{readyState:'loading',addEventListener(){},getElementById:el,querySelector:el,querySelectorAll(){return[];}},window:{confirm:()=>true,addEventListener(){},localStorage:{getItem(){return null;}},TechnoDrawing:require('../www/project-drawing.js')}};
vm.createContext(ctx);vm.runInContext(script,ctx);const a=ctx.test,j=x=>JSON.parse(JSON.stringify(x)),t=(tool,args={})=>({tool,args});


a.state=a.createDefaultState();a.state.aiEnabled=true;a.aiConfig.applyMode='auto';
const near=(x,y)=>assert(Math.abs(x-y)<1e-7,x+' != '+y);
assert(a.applyAgentActions([t('set_profile',{profile:'BOX'}),t('set_sheet_params',{thickness:1.5,radius:2.5,kfactor:.4,dimMode:'outer'}),t('set_dimensions',{box:{L:153,W:150,heights:[10,15,20,25]}})],false,a.agentBase()));
let fp=a.computeCurrentProject();assert(fp.valid);assert.throws(()=>a.plateDxf(fp));const X=fp.flatLength,Y=fp.flatY;
const items=[{kind:'hole',x:20,y:20,d:10},{kind:'hole',x:20,y:3,d:2,face:'yNeg'},{kind:'slot',x:40,y:4,d:2,length:6,axis:'x',face:'yPos'},{kind:'slot',x:55,y:8,d:4,length:10,axis:'y',face:'xNeg'},{kind:'hole',x:30,y:6,d:4,face:'xPos'}];
assert(a.applyAgentActions([t('set_dimensions',{box:{cornerInset:2.5}}),t('set_face_features',{items})],false,a.agentBase()));fp=a.computeCurrentProject();assert(fp.valid,fp.invalidReason);assert(fp.panelExport.valid);near(fp.flatLength,X);near(fp.flatY,Y);near(fp.panelExport.flatLength,X);near(fp.panelExport.flatY,Y);near(fp.faces.yNeg.L,fp.baseL-5);near(fp.faces.xNeg.L,fp.baseW-5);
const panel=a.flatFeatureMarks(fp.panelExport),box=a.flatFeatureMarks(fp);assert.equal(panel.length,box.length);
for(let i=0;i<panel.length;i++){near(panel[i].x,box[i].x);near(panel[i].y,box[i].y);}
for(let i=0;i<4;i++){const b=a.boxMachineSection(fp,1.5,i);near(b.width,(i<2?fp.baseL:fp.baseW)-5);near(b.section.flatLength,i<2?Y:X);}
assert(a.renderFlatSvg(fp).includes('data-panel="flat"'));const dxf=a.plateDxf(fp);assert.equal((dxf.match(/0\nLINE\n/g)||[]).length,4);if(process.env.BOX_DXF_FIXTURE)fs.writeFileSync(process.env.BOX_DXF_FIXTURE,dxf);
assert(a.evaluateAgentActions([t('set_dimensions',{box:{cornerInset:75}})]).error);
assert(a.evaluateAgentActions([t('set_face_features',{items:[{...items[1],x:fp.baseL-2}]})]).error);
a.setDimensionMode(a.state,'inner');let inner=a.computeCurrentProject();assert(inner.valid);near(inner.flatLength,X);near(inner.flatY,Y);near(inner.inset,2.5);
const saved=a.restoreProject(j(a.state));assert.equal(saved.box.cornerInset,2.5);
a.buildSegmentInputs();assert(el('segments-container').innerHTML.includes('box-corner'));
assert(a.applyAgentActions([t('set_dimensions',{box:{cornerInset:0}})],false,a.agentBase()));assert.throws(()=>a.plateDxf(a.computeCurrentProject()));
console.log('PASS: explicit corner inset, unchanged envelope, shorter walls, matching cutout transforms, press section, exact DXF, legacy export gate');
