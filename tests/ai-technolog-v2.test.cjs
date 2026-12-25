const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'www/index.html'), 'utf8');
const SKETCH3D_HTML = fs.readFileSync(path.join(ROOT, 'www/sketch3d.html'), 'utf8');

test('www/index.html and www/sketch3d.html have zero JS syntax errors and preserve all 10 external scripts', () => {
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m, idxCount = 0;
  while ((m = re.exec(INDEX_HTML))) {
    if (!m[1].trim()) continue;
    idxCount++;
    assert.doesNotThrow(() => new vm.Script(m[1], { filename: `index_${idxCount}.js` }));
  }
  assert.ok(idxCount >= 2, 'Expected inline scripts in index.html');

  re.lastIndex = 0;
  let s3dCount = 0;
  while ((m = re.exec(SKETCH3D_HTML))) {
    if (!m[1].trim()) continue;
    s3dCount++;
    assert.doesNotThrow(() => new vm.Script(m[1], { filename: `sketch3d_${s3dCount}.js` }));
  }
  assert.ok(s3dCount >= 1, 'Expected inline script in sketch3d.html');

  const requiredScripts = [
    'project-drawing.js', 'connection-store.js', 'composer-core.js', 'composer-ui.js',
    'cad/sheet-core.js', 'bridge/drawing-cad.js', 'drawing-cad-runtime.js',
    'app-version.js', 'update-core.js', 'update-ui.js'
  ];
  for (const sc of requiredScripts) {
    assert.ok(INDEX_HTML.includes(`src="${sc}"`), `Missing external script ${sc}`);
  }
});

test('AI 2.0 core: calc_tolerance & calc_tap_drill are read-only, exact-match taps, and human-readable fit summary', () => {
  // Verify read:true on calc_tolerance, calc_tap_drill, calc_weight_cut, inspect_3d_scene
  for (const tool of ['calc_tolerance', 'calc_tap_drill', 'calc_weight_cut', 'inspect_3d_scene']) {
    const idx = INDEX_HTML.indexOf(`${tool}:{`);
    assert.ok(idx > 0, `Tool ${tool} must exist in AGENT_ACTIONS`);
    const slice = INDEX_HTML.slice(idx, idx + 450);
    assert.ok(slice.includes('read:true'), `Tool ${tool} must be marked read:true`);
  }

  // Verify no-stub auto execution and human-readable fitSummary
  assert.ok(INDEX_HTML.includes("Натяг до "), 'calc_tolerance must report transition interference clearly');
  assert.ok(INDEX_HTML.includes("const exactHits=hits.filter(x=>x.exact)"), 'calc_tap_drill must prioritize exact thread matches');
  assert.ok(INDEX_HTML.includes("const isAutoNow=!!("), 'Auto mode must suppress "Команды готовы к применению." stub');
  assert.ok(INDEX_HTML.includes("p.innerW&&p.innerL"), 'calc_weight_cut must subtract inner cavity of hollow rect profiles');
  assert.ok(SKETCH3D_HTML.includes("innerW:"), 'sketch3d.html must report innerW/innerL for hollow rect profiles');
  assert.ok(SKETCH3D_HTML.includes("window._broadcast3DSceneState(true)"), 'sketch3d.html must broadcast initial 3D scene state on startup');
});

test('AI 2.0 header uses nowrap + ellipsis so title does not clip left on 360px phones', () => {
  const headIdx = INDEX_HTML.indexOf('id="ai-head-title"');
  assert.ok(headIdx > 0, 'Expected #ai-head-title in AI drawer header');
  const headSlice = INDEX_HTML.slice(headIdx - 220, headIdx + 260);
  assert.ok(headSlice.includes('flex-wrap:nowrap'), 'AI header must use flex-wrap:nowrap');
  assert.ok(headSlice.includes('text-overflow:ellipsis'), 'AI header title must use text-overflow:ellipsis');
});
