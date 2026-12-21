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
  assert.match(html,/verificationText:repairPrompt/);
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
