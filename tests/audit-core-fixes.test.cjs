const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CAD = require('../cad/sheet-core.js');
const Bridge = require('../bridge/drawing-cad.js');
const Runtime = require('../www/drawing-cad-runtime.js');
const Composer = require('../www/composer-core.js');

const original = 'data:image/png;base64,' + Buffer.from('audit-test-drawing-bytes').toString('base64');

test('CoT prose before JSON + slesar.sheet-section/1 with foldedSpans, mixed basis, from:end hole and slot', async () => {
  const hash = await Bridge.hashOriginal(original);
  const cotReply =
    'Шаг 1: Вид спереди — П-профиль, вид сверху — ширина 56 мм, t=1 мм.\n' +
    'Шаг 2: Полки 136 наружные, перемычка 140 внутренняя (наружный габарит 142 мм), отверстие 37 мм от края ширины.\n' +
    '```json\n' +
    JSON.stringify({
      schema: 'slesar.sheet-section/1',
      photoSha256: hash,
      analysis: 'П-образная деталь 136x142x136, ширина 56, t=1',
      material: 'unknown',
      thickness: 1,
      width: 56,
      lengths: [
        { value: 136, basis: 'outer' },
        { value: 140, basis: 'inner' },
        { value: 136, basis: 'outer' }
      ],
      bends: [
        { radius: 1, angle: 90, dir: 1 },
        { radius: 1, angle: 90, dir: 1 }
      ],
      foldedSpans: [136, 142],
      holes: [
        { leg: 0, x: 12, y: 14, basis: 'outer', from: 'start', diameter: 6.5 },
        { leg: 2, x: 37, y: 15, basis: 'outer', from: 'end', diameter: 3.5 },
        { kind: 'slot', leg: 1, x: 28, y: 70, basis: 'inner', diameter: 6, length: 16, axis: 'u' }
      ],
      missing: [],
      unsupported: []
    }) +
    '\n```';

  const draft = await Bridge.requestCandidate({
    photoDataUrl: original,
    projectDefaults: { material: 'steel', thickness: 1 },
    complete: async () => cotReply,
    resolveK: async () => ({ k: 0.4, kSource: 'local' })
  });
  assert.equal(draft.status, 'preview_unverified');
  assert.equal(draft.conflicts.length, 0);
  assert.equal(draft.summary.flatWidth, 56);
  assert.equal(draft.summary.cutoutCount, 3);
  assert.ok(draft.sectionSpec);
  assert.equal(draft.sectionSpec.holes[1].from, 'end');
});

test('foldedSpans catches 140 outer vs 140 inner error and 37 hole-coord-as-leg error', async () => {
  const hash = await Bridge.hashOriginal(original);
  // Error case A: 140 marked as outer instead of inner when overall span is 142
  const wrongBasis = {
    schema: 'slesar.sheet-section/1',
    photoSha256: hash,
    material: 'steel',
    thickness: 1,
    width: 56,
    lengths: [
      { value: 136, basis: 'outer' },
      { value: 140, basis: 'outer' }, // BUG: should be inner (142 outer)
      { value: 136, basis: 'outer' }
    ],
    bends: [{ radius: 1, angle: 90, dir: 1 }, { radius: 1, angle: 90, dir: 1 }],
    foldedSpans: [136, 142],
    holes: [],
    missing: [],
    unsupported: []
  };
  const rA = await Bridge.requestCandidate({
    photoDataUrl: original,
    complete: async () => JSON.stringify(wrongBasis),
    resolveK: async () => ({ k: 0.4, kSource: 'local' })
  });
  assert.equal(rA.status, 'preview_conflict');
  assert.ok(rA.conflicts.some(c => c.kind === 'folded_span'));

  // Error case B: hole coordinate 37 put as leg length instead of 136
  const wrongLeg = {
    ...wrongBasis,
    lengths: [
      { value: 37, basis: 'outer' },
      { value: 140, basis: 'inner' },
      { value: 37, basis: 'outer' }
    ]
  };
  const rB = await Bridge.requestCandidate({
    photoDataUrl: original,
    complete: async () => JSON.stringify(wrongLeg),
    resolveK: async () => ({ k: 0.4, kSource: 'local' })
  });
  assert.equal(rB.status, 'preview_conflict');
  assert.ok(rB.conflicts.some(c => c.kind === 'folded_span'));
});

test('per-end basis (Z-profile step) and datum-anchored reviseDocument (width + holes + from:end)', async () => {
  const hash = await Bridge.hashOriginal(original);
  const zSection = {
    schema: 'slesar.sheet-section/1',
    photoSha256: hash,
    material: 'steel',
    thickness: 2,
    width: 50,
    lengths: [
      { value: 30, basis: 'outer' },
      { value: 25, startBasis: 'outer', endBasis: 'inner' },
      { value: 40, basis: 'outer' }
    ],
    bends: [{ radius: 2, angle: 90, dir: 1 }, { radius: 2, angle: 90, dir: -1 }],
    holes: [{ leg: 2, x: 25, y: 10, basis: 'outer', from: 'end', diameter: 6 }],
    missing: [],
    unsupported: []
  };
  const state = { projectId: 'p1', photoDataUrl: original, material: 'steel', thickness: 2 };
  const draft = await Runtime.createDraft({
    state,
    complete: async () => JSON.stringify(zSection),
    resolveK: async () => ({ k: 0.4, kSource: 'local' })
  });
  const applied = await Runtime.applyDraft({ state, draft, confirmed: true });
  const doc = applied.sheetCadDocument;
  // Increase leg 2 length by +20 mm and change width from 50 to 60 mm
  const oldStraights = doc.prepared.plan.zones.filter(z => z.kind === 'straight').map(z => z.end - z.start);
  const revised = Runtime.reviseDocument({
    document: doc,
    edits: { straights: [oldStraights[0], oldStraights[1], oldStraights[2] + 20], width: 60 }
  });
  assert.equal(revised.summary.flatWidth, 60);
  // Hole anchored from:'end' at y=10 must stay exactly 10 mm from the new far end!
  const holeU = revised.prepared.blank.holes[0].reduce((s, p) => s + p.u, 0) / revised.prepared.blank.holes[0].length;
  assert.ok(Math.abs((revised.prepared.blank.length - holeU) - 10) < 1e-4);
});

test('www/index.html: Gemini thought filter, DXF for drawing/linear, trajectory for drawing, renderBoxViews symmetry', () => {
  const html = fs.readFileSync(path.join(__dirname, '../www/index.html'), 'utf8');
  let script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const end = script.lastIndexOf('})();');
  script = script.slice(0, end) +
    'globalThis.test={get state(){return state},set state(v){state=v},createDefaultState,computeCurrentProject,plateDxf,trajectoryCapable,scanTrajectory,renderSection2D,geminiReplyText,calibrationMatches};syncInputsFromState=()=>{};renderAll=()=>{};showToast=()=>{};persistWorkspace=()=>true;' +
    script.slice(end);
  const el = () => ({ value: '', hidden: false, dataset: {}, addEventListener() {}, classList: { toggle() {} }, setAttribute() {} });
  const ctx = {
    console,
    document: { readyState: 'loading', addEventListener() {}, getElementById: el, querySelector: el, querySelectorAll: () => [] },
    window: {
      confirm: () => true, addEventListener() {}, localStorage: { getItem: () => null },
      TechnoDrawing: require('../www/project-drawing.js'),
      TechnoComposer: Composer,
      SlesarSheetCore: CAD,
      SlesarDrawingCAD: Bridge,
      SlesarDrawingCadRuntime: Runtime
    }
  };
  vm.createContext(ctx);
  vm.runInContext(script, ctx);
  const a = ctx.test;

  // 1. Gemini thought filtering & real newline join
  const gReply = a.geminiReplyText({
    candidates: [{ content: { parts: [{ thought: true, text: 'internal reasoning' }, { text: '{"a":1}' }, { text: '' }] } }]
  });
  assert.equal(gReply.trim(), '{"a":1}');
  assert.ok(!gReply.includes('\\n'));

  // 2. Composer highDetail mode & CAD Bridge sends detail:'high'
  const oai = Composer.openAiContent('check', [], { dataUrl: original }, true);
  assert.equal(oai[1].image_url.detail, 'high');
  assert.ok(html.includes('C.openAiContent(visionUser,atts,originalAttachment,true)'));

  // 3. calibrationMatches checks angle when supplied
  assert.equal(a.calibrationMatches({ material: 'steel', t: 2, R: 2, angle: 90 }, { material: 'steel', thickness: 2, radius: 2 }, 90), true);
  assert.equal(a.calibrationMatches({ material: 'steel', t: 2, R: 2, angle: 90 }, { material: 'steel', thickness: 2, radius: 2 }, 135), false);

  // 4. DXF & trajectory for drawing document
  const prepared = CAD.prepare(
    { outer: [{ u: 0, v: 0 }, { u: 60 + Math.PI / 2 * (2 + 0.4 * 2), v: 0 }, { u: 60 + Math.PI / 2 * (2 + 0.4 * 2), v: 40 }, { u: 0, v: 40 }], holes: [CAD.circle(15, 20, 4)] },
    { thickness: 2, k: 0.4, straights: [30, 30], bends: [{ radius: 2, angle: 90, dir: 1 }] }
  );
  a.state = a.createDefaultState();
  a.state.sheetCadDocument = { schema: 'slesar.sheet-cad-document/1', prepared, material: 'steel' };
  const fp = a.computeCurrentProject();
  assert.equal(fp.kind, 'drawing');
  assert.equal(a.trajectoryCapable(fp), true);
  assert.equal(a.scanTrajectory(fp, 2).hit, false);
  const dxf = a.plateDxf(fp);
  assert.ok(dxf.includes('OUTLINE') && dxf.includes('CUTOUT') && dxf.includes('BEND_UP'));

  // 5. renderBoxViews places identical-height holes at identical Y relative to each wall's top
  a.state = a.createDefaultState();
  a.state.profile = 'BOX';
  a.state.box = { L: 100, W: 100, heights: [20, 20, 20, 20] };
  a.state.faceFeatures = [
    { kind: 'hole', x: 20, y: 5, d: 4, face: 'yNeg' },
    { kind: 'hole', x: 20, y: 5, d: 4, face: 'yPos' }
  ];
  const boxSvg = a.renderSection2D(a.computeCurrentProject());
  const cyMatches = [...boxSvg.matchAll(/<g data-box-face="(yNeg|yPos)">[\s\S]*?<circle[^>]*cy="([0-9.]+)"/g)];
  assert.equal(cyMatches.length, 2);
  // Both yNeg (top row cy=280) and yPos (bottom row cy=390, +110) must have the exact same offset from their wall top
  const offNeg = Number(cyMatches[0][2]) - 280;
  const offPos = Number(cyMatches[1][2]) - 390;
  assert.ok(Math.abs(offNeg - offPos) < 1e-6, `Asymmetric box hole offsets: ${offNeg} vs ${offPos}`);
});

test('tight cutout edge margin, slots, unsupported numeric sizes and runtime flag propagation', async () => {
  const hash=await Bridge.hashOriginal(original);
  const section={schema:'slesar.sheet-section/1',photoSha256:hash,material:'steel',thickness:2,width:37,
    lengths:[{value:70,basis:'outer'},{value:100,basis:'outer'},{value:70,basis:'outer'}],
    bends:[{radius:2,angle:90,dir:1},{radius:2,angle:90,dir:1}],
    holes:[{leg:0,x:18.5,y:35,basis:'outer',diameter:33}],missing:[],unsupported:[]};
  const call=async c=>Runtime.createDraft({state:{projectId:'margin',photoDataUrl:original,material:'steel',thickness:2},
    complete:async()=>JSON.stringify(c),resolveK:async()=>({k:.4,kSource:'test'})});
  let r=await call(section);
  assert.equal(r.status,'preview_unverified');assert.equal(r.needsVerification,true);
  assert.ok(r.qualityFlags.includes('tight_cutout_margin'));
  assert.match(r.warnings.join(' '),/tight_cutout_margin.*2\.00.*3\.00/);
  assert.equal(r.summary.cutoutCount,1);
  r=await call({...section,thickness:1}); // exactly 2 mm is not below the minimum
  assert.equal(r.needsVerification,false);
  r=await call({...section,thickness:1,holes:[{kind:'slot',leg:0,x:18,y:35,basis:'outer',axis:'v',diameter:6,length:33}]});
  assert.equal(r.needsVerification,true);assert.ok(r.qualityFlags.includes('tight_cutout_margin'));
  r=await call({...section,holes:[],unsupported:['Не прочитан размер 136 мм']});
  assert.equal(r.needsVerification,true);assert.ok(r.qualityFlags.includes('unaccounted_dimensions_or_cutouts'));
  r=await call({...section,holes:[],missing:['Четыре отверстия Ø3.4']});
  assert.equal(r.needsVerification,true);
  r=await call({...section,holes:[],missing:['Материал не читается']});
  assert.equal(r.needsVerification,false);
});

test('local automatic bend-direction correction triggers verification even without conflicts', async()=>{
  const hash=await Bridge.hashOriginal(original);
  const flat={schema:'slesar.sheet-flat/1',photoSha256:hash,material:'steel',thickness:1.5,length:108.3,width:26,
    bendLines:[8.7,30.5,74.8,89.7],bends:[-1,1,-1,1].map(dir=>({radius:1.5,angle:90,dir})),
    holes:[],foldedSpans:[74,24.5],missing:[],unsupported:[]};
  const r=await Runtime.createDraft({state:{projectId:'flip',photoDataUrl:original,material:'steel',thickness:1.5},
    complete:async()=>JSON.stringify(flat),resolveK:async()=>({k:.3492,kSource:'test'})});
  assert.equal(r.status,'preview_unverified');assert.equal(r.needsVerification,true);
  assert.ok(r.qualityFlags.includes('auto_corrected_bend_directions'));
  assert.deepEqual(r.prepared.plan.zones.filter(z=>z.kind==='bend').map(z=>z.dir),[-1,1,1,-1]);
});

test('actual render-and-compare canvas and conservative repair selection',async()=>{
  const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
  assert.match(html,/function renderCadVerificationSheet\(cadDraft\)/);
  assert.match(html,/cadDraft\.status==='preview_conflict'\|\|cadDraft\.needsVerification===true/);
  assert.match(html,/Automatic 2-step flow from 1 button:/);
  let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],end=script.lastIndexOf('})();');
  script=script.slice(0,end)+'globalThis.test={renderCadVerificationSheet,preferCadRepair};'+script.slice(end);
  const labels=[],canvasContext={fillRect(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},stroke(){},fill(){},setLineDash(){},fillText(t){labels.push(t);},measureText(t){return {width:t.length*8};}};
  let canvas={getContext:()=>canvasContext,toDataURL(mime){assert.equal(mime,'image/png');return 'data:image/png;base64,YQ==';}};
  const context={console,document:{readyState:'loading',addEventListener(){},createElement(tag){assert.equal(tag,'canvas');return canvas;}},
    window:{addEventListener(){},localStorage:{getItem:()=>null},SlesarSheetCore:CAD,SlesarDrawingCadRuntime:Runtime}};
  vm.createContext(context);vm.runInContext(script,context);
  const prepared=CAD.prepare({outer:[{u:0,v:0},{u:70,v:0},{u:70,v:37},{u:0,v:37}],holes:[CAD.circle(35,18.5,16.5)]},{thickness:2,k:.4,straights:[70],bends:[]});
  assert.equal(context.test.renderCadVerificationSheet({prepared}),'data:image/png;base64,YQ==');
  assert.equal(canvas.width,1200);assert.equal(canvas.height,700);
  assert(labels.some(t=>t.includes('70.00 × 37.00')));assert(labels.some(t=>t.includes('Ø33.00')&&t.includes('грань A')));
  const hash=await Bridge.hashOriginal(original);
  const flat={schema:'slesar.sheet-flat/1',photoSha256:hash,material:'steel',thickness:1.5,length:108.3,width:26,bendLines:[8.7,30.5,74.8,89.7],bends:[-1,1,-1,1].map(dir=>({radius:1.5,angle:90,dir})),holes:[5,21].flatMap(v=>[{u:4,v,diameter:2.7},{u:101.3,v,diameter:2.7}]),foldedSpans:[74,24.5],missing:[],unsupported:[]};
  const draft=await Runtime.createDraft({state:{projectId:'render-test',photoDataUrl:original,material:'steel',thickness:1.5},complete:async()=>JSON.stringify(flat),resolveK:async()=>({k:.3492,kSource:'test'})});
  assert.equal(context.test.renderCadVerificationSheet(draft),'data:image/png;base64,YQ==');
  assert(labels.some(t=>t.includes('108.30 × 26.00')));
  const bad={conflicts:[],needsVerification:true,qualityFlags:['tight_cutout_margin'],missing:[],unsupported:[]};
  const good={...bad,needsVerification:false,qualityFlags:[]};
  assert.equal(context.test.preferCadRepair(bad,good),true);
  assert.equal(context.test.preferCadRepair(good,bad),false);
  assert.equal(context.test.preferCadRepair(bad,{...good,conflicts:[{kind:'folded_span'}]}),false);
});

test('overlap reports both 1-based IDs, 0-based indices and approximate centres and sizes',()=>{
  const outer=[{u:0,v:0},{u:80,v:0},{u:80,v:30},{u:0,v:30}];
  for(const u of [20,24,26])assert.throws(()=>CAD.validateBlank({outer,holes:[CAD.circle(20,15,3),CAD.circle(u,15,3)]}),e=>{
    assert.match(e.message,/Holes overlap or touch: #2 \(index=1, u=/);
    assert.match(e.message,/#1 \(index=0, u=20\.0, v=15\.0, size≈6\.0×6\.0 mm\)/);
    return true;
  });
});

test('section diagnostics name invalid fields; optional lists default safely and 40–64 holes survive the full CAD pipeline',async()=>{
  const hash=await Bridge.hashOriginal(original);
  const section={schema:'slesar.sheet-section/1',photoSha256:hash,material:'steel',thickness:1,width:40,
    lengths:[{value:330,basis:'tangent'}],bends:[],holes:[]};
  const call=async data=>Runtime.createDraft({state:{projectId:'many-holes',photoDataUrl:original,material:'steel',thickness:1},complete:async()=>JSON.stringify(data),resolveK:async()=>({k:.35,kSource:'test'})});
  const {width,...missingWidth}=section;
  await assert.rejects(call({...missingWidth,surprise:42}),/отсутствуют ключи: width.*лишние ключи: surprise/);
  await assert.rejects(call({...section,material:'bad',width:0,bends:[{}]}),/material:.*width:.*lengths.length=1; требуется 2/);
  await assert.rejects(call({...section,bends:Array(13).fill({})}),/bends.length=13/);
  await assert.rejects(call({...section,holes:Array(65).fill({})}),/holes.length=65/);
  await assert.rejects(call({...section,missing:null}),/missing: ожидается массив/);
  for(const count of [40,64]){
    const holes=Array.from({length:count},(_,i)=>({leg:0,x:10+20*(i%2),y:5+10*Math.floor(i/2),basis:'tangent',diameter:4}));
    const draft=await call({...section,holes});
    assert.equal(draft.summary.cutoutCount,count);
    assert.equal(draft.prepared.blank.holes.length,count);
    assert.deepEqual(draft.missing,[]);assert.deepEqual(draft.unsupported,[]);
  }
});

test('short CAD continuation is tied to latest failed drawing and retry prefixes do not grow',()=>{
  const D=require('../www/project-drawing.js');
  const prev={role:'assistant',retryPhotoKey:D.key(original),retryPrompt:'Построй проект по чертежу. Исходная задача: Построй проект по чертежу. Исходная задача: Скоба 2 мм',retryError:'Holes overlap or touch: #2 vs #1'};
  const state={photoDataUrl:original,aiMessages:[prev],drawingMemory:{photoKey:D.key(original),text:'cached'}};
  for(const q of ['Продолжи','повтори!','исправь','перестрой','попробуй ещё раз.']){
    assert.equal(D.continuationFor(state,q),prev);assert.equal(D.isBuildRequest(q,state),true);
    assert.equal(D.requestContext(q,'chat',state),'project');assert.equal(D.plan(state,q).photo.dataUrl,original);
  }
  const once=D.retryBuildPrompt(prev);
  assert.equal((once.match(/Исходная задача:/g)||[]).length,1);
  assert.match(once,/Скоба 2 мм/);assert.match(once,/Holes overlap or touch/);
  assert.equal(D.retryBuildPrompt({...prev,retryPrompt:once}),once);
  assert.equal(D.continuationFor({...state,photoDataUrl:'data:image/png;base64,YQ=='},'продолжи'),null);
  assert.equal(D.continuationFor({...state,aiMessages:[prev,{role:'assistant',text:'Другая задача'}]},'продолжи'),null);
  assert.equal(D.continuationFor(state,'расскажи как продолжить'),null);
  const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
  assert.match(html,/D\.continuationFor\(state,entered\)/);
  assert.match(html,/retryPrompt:D\.retryTask\(q\)/);
  assert.match(html,/composer\.runPrompt\(window\.TechnoDrawing\.retryBuildPrompt\(m\)\)/);
  assert.match(html,/Исходная задача:/);
});

test('prompt requires a provisional multi-view section and correctly expands square mounting patterns',async()=>{
  const hash=await Bridge.hashOriginal(original),prompt=Bridge.makePrompt(hash,null);
  assert.match(prompt,/Use slesar\.sheet-needs-input\/1 ONLY if profile, bend count or ALL overall dimensions are unreadable/);
  assert.match(prompt,/return slesar\.sheet-section\/1; omit only unplaceable secondary holes/);
  assert.match(prompt,/□S/);assert.match(prompt,/\(±S\/2, ±S\/2\) simultaneously along u AND v/);
  assert.match(prompt,/never single-axis/);assert.match(prompt,/never copy empty-project defaults \(e\.g\. t=2, R=2\.5\)/);
  assert.match(prompt,/applies to ALL faces/);assert.match(prompt,/straights\.length/);assert.match(prompt,/same sheet/);
});

test('needs-input fallback builds a real section once, preserves questions on failure and stops on cancellation',async()=>{
  const html=fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
  assert.match(html,/const details=\[\]; \/\/ Fast mode: send original image only/);
  assert.match(html,/Не возвращай slesar\.sheet-needs-input\/1\. Построй лучший предварительный slesar\.sheet-section\/1/);
  let script=html.match(/<script>([\s\S]*?)<\/script>/)[1],end=script.lastIndexOf('})();');
  script=script.slice(0,end)+'globalThis.retry=createCadDraftWithClarificationRetry;'+script.slice(end);
  const context={console,document:{readyState:'loading',addEventListener(){}},window:{addEventListener(){},localStorage:{getItem:()=>null}}};
  vm.createContext(context);vm.runInContext(script,context);
  const hash=await Bridge.hashOriginal(original);
  const needs=JSON.stringify({schema:'slesar.sheet-needs-input/1',photoSha256:hash,questions:['Укажите привязку отверстия']});
  const section=JSON.stringify({schema:'slesar.sheet-section/1',photoSha256:hash,material:'steel',thickness:1,width:56,lengths:[{value:136,basis:'outer'},{value:142,basis:'outer'},{value:136,basis:'outer'}],bends:[{radius:1,angle:90,dir:1},{radius:1,angle:90,dir:1}],holes:[],missing:['Неясная привязка отверстия'],unsupported:[]});
  const state={projectId:'retry',photoDataUrl:original,material:'steel',thickness:2,radius:2.5},run=()=>true;
  let calls=0,notices=0;
  const options={state,userText:'Построй проект по чертежу.',signal:new AbortController().signal,resolveK:async()=>({k:.35,kSource:'test'}),complete:async q=>{
    assert.equal(q.originalImage,original);calls++;
    if(calls===1)return needs;
    assert.match(q.user,/Не возвращай slesar\.sheet-needs-input\/1/);assert.match(q.user,/Укажите привязку отверстия/);
    return section;
  }};
  const draft=await context.retry(Runtime.createDraft,options,run,()=>notices++);
  assert.equal(calls,2);assert.equal(notices,1);assert.equal(draft.prepared.plan.t,1);assert.equal(draft.summary.flatWidth,56);assert.equal(draft.summary.bendCount,2);assert.equal(draft.needsVerification,true);
  calls=0;await assert.rejects(context.retry(Runtime.createDraft,{...options,complete:async()=>{calls++;return needs;}},run,()=>{}),/Требуется уточнение чертежа: Укажите привязку отверстия/);assert.equal(calls,2);
  calls=0;await assert.rejects(context.retry(Runtime.createDraft,{...options,complete:async()=>{calls++;if(calls===1)return needs;throw Error('HTTP 500');}},run,()=>{}),/Укажите привязку отверстия.*HTTP 500/);assert.equal(calls,2);
  calls=0;await assert.rejects(context.retry(Runtime.createDraft,{...options,complete:async()=>{calls++;return 'invalid JSON';}},run,()=>{}),/JSON candidate/);assert.equal(calls,1);
  const ctrl=new AbortController();calls=0;
  await assert.rejects(context.retry(Runtime.createDraft,{...options,signal:ctrl.signal,complete:async()=>{calls++;return needs;}},run,()=>ctrl.abort()),/Требуется уточнение/);assert.equal(calls,1);
});

test('relaxed lengths[i] accepts string value and metadata; errors show received object', async () => {
  const hash = await Bridge.hashOriginal(original);
  const section = {
    schema: 'slesar.sheet-section/1',
    photoSha256: hash,
    material: 'steel',
    thickness: 1,
    width: 56,
    lengths: [
      { value: '136', basis: 'outer', label: 'A' },
      { value: 140, basis: 'outer', startBasis: 'inner', endBasis: 'inner', note: 'перемычка' },
      { value: '136', basis: 'outer', source: 'вид А' }
    ],
    bends: [{ radius: 1, angle: 90, dir: 1 }, { radius: 1, angle: 90, dir: 1 }],
    foldedSpans: [136, 142],
    holes: [],
    missing: [],
    unsupported: []
  };
  const draft = await Runtime.createDraft({
    state: { projectId: 'relaxed-len', photoDataUrl: original, material: 'steel', thickness: 1 },
    complete: async () => JSON.stringify(section),
    resolveK: async () => ({ k: 0.35, kSource: 'test' })
  });
  assert.equal(draft.status, 'preview_unverified');
  assert.equal(draft.summary.flatWidth, 56);

  const bad = { ...section, lengths: [{ value: 'bad', basis: 'outer' }, { value: 140, basis: 'inner' }, { value: 136, basis: 'outer' }] };
  await assert.rejects(
    Runtime.createDraft({
      state: { projectId: 'bad-len', photoDataUrl: original, material: 'steel', thickness: 1 },
      complete: async () => JSON.stringify(bad),
      resolveK: async () => ({ k: 0.35, kSource: 'test' })
    }),
    /Уточните номинальный размер полки 1 \(получено: \{"value":"bad","basis":"outer"\}\)/
  );
});

test('two-step text-to-CAD pipeline sends no image on step 2 and preserves step 1 summary in index.html', async () => {
  const hash = await Bridge.hashOriginal(original);
  const reading = 'П-профиль, 2 гиба 90°, R1, t=1 мм, ширина 56 мм, полки 136/140 внутр./136.';
  const p = Bridge.makeTextToCadPrompt(hash, reading, null);
  assert.match(p, /NO image attached/);
  assert.ok(p.includes(reading));
  assert.match(p, /□S/);

  let receivedArgs = null;
  const draft = await Runtime.createDraft({
    state: { projectId: 'two-step', photoDataUrl: original, material: 'steel', thickness: 1 },
    readingText: reading,
    complete: async args => {
      receivedArgs = args;
      return JSON.stringify({
        schema: 'slesar.sheet-section/1',
        photoSha256: hash,
        material: 'steel',
        thickness: 1,
        width: 56,
        lengths: [{ value: 136, basis: 'outer' }, { value: 140, basis: 'inner' }, { value: 136, basis: 'outer' }],
        bends: [{ radius: 1, angle: 90, dir: 1 }, { radius: 1, angle: 90, dir: 1 }],
        foldedSpans: [136, 142],
        holes: [],
        missing: [],
        unsupported: []
      });
    },
    resolveK: async () => ({ k: 0.35, kSource: 'test' })
  });
  assert.equal(receivedArgs.textOnly, true);
  assert.equal(receivedArgs.originalImage, undefined);
  assert.equal(draft.summary.flatWidth, 56);

  const html = fs.readFileSync(path.join(__dirname, '../www/index.html'), 'utf8');
  assert.match(html, /const readDrawingPlainText=/);
  assert.match(html, /const callCadTextOnly=/);
  assert.match(html, /Шаг 1\/2: читаю чертёж/);
  assert.match(html, /Шаг 2\/2: собираю 2D\/3D-модель/);
  assert.ok(html.includes('finally{clearTimeout(timer);if(activeAiRequest===run)activeAiRequest=null;}'));
});

test('separate Step 2 timer, clean network retry errors, CAD routing for saved analysis, and U/Z bend-dir rule', async () => {
  const D = require('../www/project-drawing.js');
  // 1. "по сохранённому разбору" routes to CAD Bridge (with hole support), not legacy CUSTOM
  assert.equal(D.isBuildRequest('Построй модель по сохранённому разбору.'), true);
  assert.equal(D.isBuildRequest('Построй проект по разбору'), true);
  // 2. Transient network/abort errors are stripped from retryBuildPrompt
  const netRetry = D.retryBuildPrompt({ retryPrompt: 'Построй проект по чертежу.', retryError: 'Failed to fetch' });
  assert.ok(!netRetry.includes('Failed to fetch'));
  const abortRetry = D.retryBuildPrompt({ retryPrompt: 'Построй проект по чертежу.', retryError: 'signal is aborted without reason' });
  assert.ok(!abortRetry.includes('aborted'));
  const cadRetry = D.retryBuildPrompt({ retryPrompt: 'Построй проект по чертежу.', retryError: 'Holes overlap or touch: #2 vs #1' });
  assert.ok(cadRetry.includes('Holes overlap or touch'));
  // 3. Explicit U/Z bend-dir rule and non-null width guidance in makeTextToCadPrompt
  const hash = await Bridge.hashOriginal(original);
  const p = Bridge.makeTextToCadPrompt(hash, 'П-образный профиль, 2 гиба, ширина 56 мм.', null);
  assert.match(p, /SAME dir sign \(1,1 or -1,-1\)/);
  assert.match(p, /COMMON transverse width of an individual face/);
  assert.match(p, /NEVER put the folded profile envelope/);
  // 4. Separate timer reset before Step 2 in www/index.html
  const html = fs.readFileSync(path.join(__dirname, '../www/index.html'), 'utf8');
  assert.match(html, /const resetTimer=\(\)=>\{/);
  assert.match(html, /resetTimer\(\);\s*let cadDraft=await CADRuntime\.createDraft/);
});

test('flat segmentChain solver + hole dedupe builds 4-bend bracket (108.3x26) cleanly', async () => {
  const hash = await Bridge.hashOriginal(original);
  const flatWithChain = {
    schema: 'slesar.sheet-flat/1',
    photoSha256: hash,
    material: 'steel',
    thickness: '1.5',
    length: 108.3,
    width: 26,
    segmentChain: [8.7, 21.8, 44.3, 14.9, 18.7],
    bends: [-1, 1, -1, 1].map(dir => ({ radius: 1.5, angle: 90, dir })),
    // 4 real holes + 4 duplicates as if read from two projections
    holes: [
      { u: 4, v: 5, diameter: 2.7 }, { u: 4, v: 21, diameter: 2.7 },
      { u: 101.3, v: 5, diameter: 2.7 }, { u: 101.3, v: 21, diameter: 2.7 },
      { u: 4.1, v: 5.0, diameter: 2.7 }, { u: 4.0, v: 21.1, diameter: 2.7 },
      { u: 101.2, v: 5.0, diameter: 2.7 }, { u: 101.3, v: 21.0, diameter: 2.7 }
    ],
    foldedSpans: [74, 24.5]
  };
  const draft = await Runtime.createDraft({
    state: { projectId: 'bracket-chain', photoDataUrl: original, material: 'steel', thickness: 1.5 },
    complete: async () => JSON.stringify(flatWithChain),
    resolveK: async () => ({ k: 0.3492, kSource: 'test' })
  });
  assert.equal(draft.status, 'preview_unverified');
  assert.equal(draft.conflicts.length, 0);
  assert.equal(draft.summary.bendCount, 4);
  assert.equal(draft.summary.cutoutCount, 4);
  assert.ok(Math.abs(draft.summary.flatLength - 108.3) < 0.05);
  assert.equal(draft.summary.flatWidth, 26);
});

test('mountSquare auto-expands 4 corner holes (±S/2, ±S/2) and skips colliding hole instead of crashing', async () => {
  const hash = await Bridge.hashOriginal(original);
  const section = {
    schema: 'slesar.sheet-section/1',
    photoSha256: hash,
    material: 'steel',
    thickness: 1,
    width: 56,
    lengths: [{ value: 136, basis: 'outer' }, { value: 140, basis: 'inner' }, { value: 136, basis: 'outer' }],
    bends: [{ radius: 1, angle: 90, dir: 1 }, { radius: 1, angle: 90, dir: 1 }],
    foldedSpans: [136, 142],
    holes: [
      { leg: 0, x: 28, y: 14, basis: 'outer', diameter: 14, mountSquare: { size: 17, diameter: 3.4 } },
      { leg: 0, x: 28, y: 47, basis: 'outer', diameter: 24, mountSquare: { size: 22, diameter: 3.4 } },
      // Accidental overlapping secondary hole should be skipped with a warning, not crash the whole part
      { leg: 0, x: 28, y: 18, basis: 'outer', diameter: 4 }
    ],
    missing: [],
    unsupported: []
  };
  const draft = await Runtime.createDraft({
    state: { projectId: 'mount-sq', photoDataUrl: original, material: 'steel', thickness: 1 },
    complete: async () => JSON.stringify(section),
    resolveK: async () => ({ k: 0.35, kSource: 'test' })
  });
  assert.equal(draft.status, 'preview_unverified');
  // 2 main holes + 8 auto-expanded square corners = 10; overlapping hole skipped cleanly
  assert.equal(draft.summary.cutoutCount, 10);
  assert.ok(draft.missing.some(m => m.includes('перекрывается')));
});

test('conflict override allows opening conflicted draft for manual editing while preserving default block', async () => {
  const hash = await Bridge.hashOriginal(original);
  const state = { projectId: 'conflict-override', photoDataUrl: original, material: 'steel', thickness: 1 };
  const draft = await Runtime.createDraft({
    state,
    complete: async () => JSON.stringify({
      schema: 'slesar.sheet-section/1', photoSha256: hash, material: 'steel', thickness: 1, width: 56,
      lengths: [{ value: 136, basis: 'outer' }, { value: 140, basis: 'outer' }, { value: 136, basis: 'outer' }],
      bends: [{ radius: 1, angle: 90, dir: 1 }, { radius: 1, angle: 90, dir: 1 }],
      foldedSpans: [136, 142], holes: [], missing: [], unsupported: []
    }),
    resolveK: async () => ({ k: 0.35, kSource: 'test' })
  });
  assert.equal(draft.status, 'preview_conflict');
  await assert.rejects(Runtime.applyDraft({ state, draft, confirmed: true }), /конфликт/);
  const applied = await Runtime.applyDraft({ state, draft, confirmed: true, allowConflict: true });
  assert.equal(applied.sheetCadDocument.manufacturingVerified, false);

  const html = fs.readFileSync(path.join(__dirname, '../www/index.html'), 'utf8');
  assert.match(html, /data-save-cad-conflict/);
  assert.ok(fs.existsSync(path.join(__dirname, '../start-preview.bat')));
});

test('P0+P1 AI/CAD core fixes: 0-bend flat, swapped foldedSpans, slot x/y axis, text-to-CAD photoSha256, memory & 3D centering', async () => {
  // 1) 0-bend flat plate without bendLines + x/y slot axis normalization + photoSha256 auto-fill in text-to-CAD mode
  const r0 = await Bridge.requestCandidate({
    photoDataUrl: original,
    readingText: 'Пластина 120×60 мм, t=2 мм, паз 20×8 по оси x.',
    complete: async () => JSON.stringify({
      schema: 'slesar.sheet-flat/1',
      photoSha256: 'auto',
      material: 'steel',
      thickness: 2,
      length: 120,
      width: 60,
      bendLines: [],
      bends: [],
      holes: [{ kind: 'slot', u: 60, v: 30, diameter: 8, length: 20, axis: 'x' }],
      foldedSpans: [null, null],
      missing: [],
      unsupported: []
    }),
    resolveK: async () => ({ k: [], kSource: 'не требуется — гибов нет' })
  });
  assert.equal(r0.status, 'preview_unverified');
  assert.equal(r0.summary.bendCount, 0);
  assert.equal(r0.summary.cutoutCount, 1);

  // 2) Swapped foldedSpans [142, 136] for U-profile should not trigger false preview_conflict
  const rSwap = await Bridge.requestCandidate({
    photoDataUrl: original,
    readingText: 'П-профиль 136, 142, 136 мм, ширина 56 мм, t=1 мм.',
    complete: async () => JSON.stringify({
      schema: 'slesar.sheet-section/1',
      photoSha256: '0000',
      material: 'steel',
      thickness: '1',
      width: '56',
      lengths: [{ value: 136, basis: 'outer' }, { value: 142, basis: 'outer' }, { value: 136, basis: 'outer' }],
      bends: [{ radius: 1, angle: 90, dir: 1, note: 'left' }, { radius: 1, angle: 90, dir: 1 }],
      foldedSpans: [142, 136],
      holes: [{ kind: 'slot', leg: 1, x: 28, y: 71, basis: 'outer', diameter: 8, length: 20, axis: 'x' }],
      missing: [],
      unsupported: []
    }),
    resolveK: async () => ({ k: 0.35, kSource: 'test' })
  });
  assert.equal(rSwap.status, 'preview_unverified');
  assert.equal(rSwap.conflicts.length, 0);
  assert.equal(rSwap.summary.cutoutCount, 1);

  // 3) TechnoDrawing MAX_MEMORY === 12000 & replacePhoto resets aiShapeHint
  const TechnoDrawing = require('../www/project-drawing.js');
  assert.equal(TechnoDrawing.MAX_MEMORY, 12000);
  const st = { photoDataUrl: original, aiShapeHint: 'BOX', drawingMemory: { photoKey: 'k', text: 'old' } };
  TechnoDrawing.replacePhoto(st, '');
  assert.equal(st.aiShapeHint, 'AUTO');
  assert.equal(st.drawingMemory, null);

  // 4) index.html & sketch3d.html fixes
  const html = fs.readFileSync(path.join(__dirname, '../www/index.html'), 'utf8');
  assert.match(html, /edit_cad_drawing:\{rules:/);
  assert.match(html, /applyAgentActions\(actions3d,false,requestSnapshot\)/);
  assert.match(html, /function aiTempOpt\(/);
  const sketch3d = fs.readFileSync(path.join(__dirname, '../www/sketch3d.html'), 'utf8');
  assert.match(sketch3d, /var tc = shapeCenter\(tgtC\);/);
});

test('Stage 1+2 features: shape router, visual verify button, holes UI, tonnage/springback, techcard, STL & scene3d sync', () => {
  const html = fs.readFileSync(path.join(__dirname, '../www/index.html'), 'utf8');
  assert.match(html, /isSheetBoxOrRound/);
  assert.match(html, /data-verify-cad/);
  assert.match(html, /data-cad-del-hole/);
  assert.match(html, /cad-add-hole-btn/);
  assert.match(html, /id="cad-tech-meta"/);
  assert.match(html, /id="plate-export-techcard"/);
  assert.match(html, /scene_3d_full/);
  const dev3dScript = html.slice(html.indexOf('<script id="dev3d-loader">'));
  assert.match(dev3dScript, /window\.__technoProject3d/);
  assert.doesNotMatch(dev3dScript, /\bstate\s*&&|\bstate\.scene3d/);
  const sketch3d = fs.readFileSync(path.join(__dirname, '../www/sketch3d.html'), 'utf8');
  assert.match(sketch3d, /exportSketch3dStl/);
  assert.match(sketch3d, /btn-export-stl/);
  assert.match(sketch3d, /load_project_scene/);
});

test('6-class Step 1 classifier, ESKD baseline rule, 3D arc/sector shape & smart 3D fallback', () => {
  const html = fs.readFileSync(path.join(__dirname, '../www/index.html'), 'utf8');
  assert.match(html, /КЛАСС: ЛИСТ_ГИБКА \| ЛИСТ_ПЛАСТИНА \| ЛИСТ_КОРОБ \| ЛИСТ_ОБЕЧАЙКА \| ЛИСТ_КОНУС \| СБОРКА_3D/);
  assert.match(html, /ПРАВИЛО РАЗМЕРОВ ЕСКД/);
  assert.match(html, /tryBuild3dAssemblyFromReading/);
  assert.match(html, /'arc','sector','ring_arc'/);
  const sketch3d = fs.readFileSync(path.join(__dirname, '../www/sketch3d.html'), 'utf8');
  assert.match(sketch3d, /k === 'arc' \|\| k === 'sector' \|\| k === 'ring_arc'/);
});
