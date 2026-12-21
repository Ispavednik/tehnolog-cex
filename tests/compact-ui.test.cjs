// Run: node tests/compact-ui.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname,'../www/index.html'),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(script);
const a=script.indexOf('      function aiProviderDefault(');
const b=script.indexOf('      function updateAiProviderUI(');
assert(a>=0&&b>a);
const ctx={URL};vm.createContext(ctx);vm.runInContext(script.slice(a,b),ctx);
assert.equal(ctx.aiProviderDefault('anymodel'),'https://anymodel.org/v1');
assert.equal(ctx.aiApiUrl('https://example.test/v1/chat/completions','models'),'https://example.test/v1/models');
assert.equal(ctx.aiApiUrl('https://example.test/v1/','chat/completions'),'https://example.test/v1/chat/completions');
for(const u of ['http://example.test','https://a:b@example.test','https://example.test/?secret=x','https://example.test/#x'])assert.throws(()=>ctx.aiApiUrl(u,'models'));
for(const id of ['ai-model','ai-model-list','ai-load-models','ai-settings-toggle','ai-input','ai-photo-attach','machine-panel','flat-preview','kfactor','photo-file-input']) {
  assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
}
assert(!html.includes('https://anymodel.org/?ref=X2WPTDT'));
for(const id of ['ai-provider','ai-provider-name','ai-endpoint','ai-key'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
for(const id of ['ai-connection-select','ai-apply-mode','ai-context-mode','ai-skill-text'])assert(!html.includes('id="'+id+'"'),id);
assert(html.indexOf('class="card machine-card"')<html.indexOf('id="machine-panel"'));
console.log('PASS: syntax, URL normalization and invalid URLs, controls, simplified provider UI');
