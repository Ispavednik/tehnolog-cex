const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],end=script.lastIndexOf('})();');
script=script.slice(0,end)+`globalThis.test={get state(){return state},set state(v){state=v},aiConfig,createDefaultState,restoreProject,computeCurrentProject,faceGeometry,featureContour,faceFeatureError,flatFeatureMarks,faceMesh,render3DCanvas,renderSection2D,renderFlatSvg,renderFlatValues,bindFaceEvents,renderFacePanel,bindSketchEvents,sketchEditor,selectSketchProfile,selectSketchTool,addSketchPoint,agentBase,evaluateAgentActions,applyAgentActions,machineCapable,bendOrderFor,compareMachineVariants,setDimensionMode,plateOutlineGeometry,plateFace,plateWithOutline,closeSketchPlate,commitPlateOutline,buildSegmentInputs,validateAgentArgs,computePanel,triangulateOutline,flatFeatureMarks,foldFactors,getProjectSnapshotForAi,plateDxf};syncInputsFromState=()=>{};renderAll=()=>{};showToast=m=>globalThis.toast=m;persistWorkspace=()=>true;`+script.slice(end);
const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,{value:'',hidden:false,handlers:{},dataset:{},addEventListener(n,fn){this.handlers[n]=fn;},classList:{toggle(){}},setAttribute(){},setPointerCapture(){}});return nodes.get(id)};
const ctx={console,document:{readyState:'loading',addEventListener(){},getElementById:el,querySelector:el,querySelectorAll(){return[];}},window:{confirm:()=>true,addEventListener(){},localStorage:{getItem(){return null;}},TechnoDrawing:require('../www/project-drawing.js')}};
vm.createContext(ctx);vm.runInContext(script,ctx);const a=ctx.test,j=x=>JSON.parse(JSON.stringify(x)),t=(tool,args={})=>({tool,args});


const near=(x,y)=>assert(Math.abs(x-y)<1e-7,x+' != '+y);
const f=(edge,angle=90,dir=1,insetStart=2,insetEnd=2)=>({edge,height:20,angle,dir,insetStart,insetEnd});
a.state=a.createDefaultState();a.state.aiEnabled=true;a.aiConfig.applyMode='auto';
const polygon={kind:'polygon',points:[{x:0,y:0},{x:100,y:0},{x:100,y:45},{x:60,y:70},{x:0,y:70}]};
const actions=[t('set_profile',{profile:'PLATE'}),t('set_sheet_params',{thickness:1.5,radius:2.5,kfactor:.4,dimMode:'outer'}),t('set_dimensions',{plate:{outline:polygon}}),t('set_panel_flanges',{items:[f(1),f(3,45,-1)]})];
assert(a.applyAgentActions(actions,false,a.agentBase()));let fp=a.computeCurrentProject();assert(fp.valid,fp.invalidReason);assert.equal(fp.kind,'panel');assert.equal(fp.bendCount,2);
near(fp.flanges[0].width,96);near(fp.flanges[0].straight,16);near(fp.flanges[0].ba,Math.PI/2*3.1);near(fp.flanges[1].ba,Math.PI/4*3.1);assert(fp.boundary.length>polygon.points.length);
assert.deepEqual(j(fp.angles),[90,45]);assert.deepEqual(j(fp.dirs),[1,-1]);assert.equal(fp.axes.length,2);assert.equal(fp.faces.edge1.L,96);
const items=[{kind:'hole',face:'edge1',x:10,y:7,d:4},{kind:'slot',face:'edge3',x:12,y:5,d:4,length:9,axis:'x'},{kind:'hole',x:20,y:20,d:8}];
assert(a.applyAgentActions([t('set_face_features',{items})],false,a.agentBase()));fp=a.computeCurrentProject();assert(fp.valid);assert.equal(fp.faces.edge3.features.length,1);
const marks=a.flatFeatureMarks(fp),slot=marks.find(f=>f.face==='edge3');assert(Math.abs(slot.rotation)>1);assert(a.renderFlatSvg(fp).includes('data-panel="flat"'));assert(a.renderFlatSvg(fp).includes('matrix('));assert(a.renderSection2D(fp).includes('Ребро 3'));assert(a.renderFlatValues(fp).includes('ребро 3'));
const dxf=a.plateDxf(fp);assert(dxf.includes('BEND_UP'));assert(dxf.includes('BEND_DOWN'));assert.equal((dxf.match(/0\nLINE\n/g)||[]).length,2);if(process.env.PANEL_DXF_FIXTURE)fs.writeFileSync(process.env.PANEL_DXF_FIXTURE,dxf);
const oldX=fp.flatLength,oldY=fp.flatY,oldMarks=j(marks);
a.setDimensionMode(a.state,'inner');fp=a.computeCurrentProject();near(fp.flatLength,oldX);near(fp.flatY,oldY);for(let i=0;i<marks.length;i++){near(a.flatFeatureMarks(fp)[i].x,oldMarks[i].x);near(a.flatFeatureMarks(fp)[i].y,oldMarks[i].y);}
assert(a.applyAgentActions([t('set_bend_order',{order:[2,1]})],false,a.agentBase()));assert.deepEqual(j(a.foldFactors(fp,.5)),[0,1]);
const saved=a.restoreProject(j(a.state));assert.deepEqual(j(saved.plate.flanges),j(a.state.plate.flanges));
let holes=0,paths=0;const canvas=el('canvas-3d');canvas.getBoundingClientRect=()=>({width:360,height:260});canvas.getContext=()=>({setTransform(){},clearRect(){},beginPath(){paths=0;},moveTo(x,y){assert(Number.isFinite(x+y));paths++;},lineTo(x,y){assert(Number.isFinite(x+y));},closePath(){},fill(rule){assert.equal(rule,'evenodd');holes+=Math.max(0,paths-1);},stroke(){}});
a.state.cadMode='3d';for(const pct of [0,50,100]){a.state.foldPct=pct;a.render3DCanvas(fp);}assert.equal(holes,18);
assert(a.evaluateAgentActions([t('set_face_features',{items:[{...items[0],y:50}]})]).error);
assert(a.evaluateAgentActions([t('set_panel_flanges',{items:[f(1)]})]).error);
assert(!a.validateAgentArgs(t('set_panel_flanges',{items:[f(1,180)]})));
const concave={L:100,W:100,outline:{kind:'polygon',points:[{x:0,y:0},{x:100,y:0},{x:100,y:30},{x:30,y:30},{x:30,y:100},{x:0,y:100}]},flanges:[f(3),f(4)]};
assert.equal(a.computePanel(concave,[],1.5,2.5,.4,'outer').valid,false); // inside concave corner collides
const rect={L:100,W:80,flanges:[f(1),f(2),f(3),f(4)]};
assert(a.computePanel(rect,[],1.5,2.5,.4,'outer').valid);
a.state.plate=rect;a.state.faceFeatures=[];const reversed={outline:{...polygon,points:[...polygon.points].reverse()},flanges:[f(2)]};assert(a.computePanel(reversed,[],1.5,2.5,.4,'outer').valid);
const self={...rect,flanges:[f(1),f(1)]};assert(!a.computePanel(self,[],1.5,2.5,.4,'outer').valid);
a.state=saved;a.renderFacePanel(a.computeCurrentProject());a.buildSegmentInputs();assert(el('segments-container').innerHTML.includes('panel-flanges'));
console.log('PASS: arbitrary base, diagonal independently hinged flanges, angles/directions, flat outlines and cutouts, inverse dimensions, order, concave collision, 3D and migration');
