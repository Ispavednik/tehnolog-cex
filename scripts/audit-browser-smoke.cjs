const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve('audit-213/extracted/assets/public');
(async()=>{
const server=http.createServer((req,res)=>{const f=path.join(root,req.url==='/'?'index.html':req.url.split('?')[0]);try{res.setHeader('Content-Type',f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8');res.end(fs.readFileSync(f))}catch{res.statusCode=404;res.end()}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
try{
const page=await b.newPage({viewport:{width:393,height:830},isMobile:true,hasTouch:true});page.setDefaultTimeout(7000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:')?r.continue():r.abort());
await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForTimeout(300);console.log('BOOT',await page.title(),await page.locator('#flat-length').innerText());
await page.locator('#cad-forms summary').click();await page.locator('[data-prof="BOX"]').click();
await page.locator('[data-acc="acc-sheet"]').click();
for(const [id,v] of [['box-L','153'],['box-W','150'],['box-H','10'],['thickness','1.5'],['radius','2.5']]){const el=page.locator('#'+id);await el.fill(v);await el.dispatchEvent('change');}
console.log('BOX',await page.locator('#flat-length').innerText(),await page.locator('#project-meta').innerText());
await page.locator('[data-cadmode="3d"]').click();await page.waitForTimeout(200);console.log('3D',await page.locator('canvas').count(),await page.locator('[data-cadmode="3d"]').getAttribute('class'));
await page.locator('#open-simulation').click();await page.waitForTimeout(200);console.log('SIM',await page.locator('#machine-stage option').count(),await page.locator('#machine-svg svg').count(),await page.locator('#machine-status').innerText());await page.locator('#machine-scan').click();console.log('SCAN',await page.locator('#machine-result').innerText());
await page.locator('[data-nav="bending"]').click();await page.locator('#save-project-btn').click();await page.locator('#project-name-input').fill('AUDIT BOX');await page.locator('#confirm-save-project-btn').click();console.log('SAVE',await page.locator('#projects-count').innerText());if(await page.locator('#close-projects-btn').isVisible())await page.locator('#close-projects-btn').click();await page.reload();await page.waitForTimeout(350);console.log('RELOAD',await page.locator('#projects-count').innerText(),await page.locator('#project-meta').innerText(),await page.locator('#flat-length').innerText());await page.locator('[data-nav="tolerances"]').click();console.log('TOL',await page.locator('#tol-kpis').innerText());await page.locator('[data-nav="taps"]').click();console.log('TAPS',await page.locator('#tap-tbody tr').count());
await page.locator('[data-nav="bending"]').click();
let requests=0;const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
await page.route('https://audit.invalid/**',async r=>{
 const req=r.request();if(req.method()==='OPTIONS')return r.fulfill({status:204,headers:cors});
 if(req.url().endsWith('/models'))return r.fulfill({json:{data:[{id:'audit-model-1'},{id:'audit-model-2'}]},headers:cors});
 requests++;const body=req.postDataJSON(),q=JSON.stringify(body.messages.at(-1));
 const answer=q.includes('Привет')?'Привет! Это тестовый ответ.': 'Подготовил короб.\n```json\n'+JSON.stringify({actions:[{tool:'set_profile',args:{profile:'box'}},{tool:'set_dimensions',args:{box:{L:160,W:150,H:12}}},{tool:'switch_view',args:{tab:'bending',cadMode:'3d'}}]})+'\n```';
 return r.fulfill({json:{choices:[{message:{content:answer}}]},headers:cors});
});
await page.locator('#ai-mode-toggle').click();
await page.locator('#ai-settings-toggle').click();
await page.locator('#ai-provider').selectOption('openai');
await page.locator('#ai-endpoint').fill('https://audit.invalid/v1');
await page.locator('#ai-key').fill('synthetic-test-key-not-real');
await page.locator('#ai-load-models').click();
await page.waitForFunction(()=>document.getElementById('ai-model-status').textContent.includes('Моделей: 2'));
await page.locator('#ai-save-cfg-btn').click();
await page.locator('#ai-config-panel').waitFor({state:'hidden'});
await page.locator('#ai-model-open').click();
await page.locator('[data-model="audit-model-2"]').click();
await page.waitForTimeout(200);
await page.locator('#ai-model-open').click();
assert.equal(await page.locator('[data-model]').count(),2);
await page.locator('[data-model="audit-model-1"]').click();
await page.locator('#ai-input').fill('Привет');
await page.locator('#ai-send-btn').click();
await page.waitForFunction(()=>document.getElementById('ai-messages').textContent.includes('Это тестовый ответ'));
assert.equal(await page.locator('#ai-input').inputValue(),'');
console.log('AI CHAT',requests,'draft cleared');
await page.locator('#ai-input').fill('Построй короб 160 на 150 с бортами 12 мм');
await page.locator('#ai-send-btn').click();
await page.locator('[data-apply-msg]').waitFor({state:'visible'});
assert.equal(await page.locator('#flat-length').innerText(),'166.74');
await page.locator('[data-apply-msg]').click();
await page.waitForFunction(()=>document.getElementById('flat-length').textContent!=='166.74');
console.log('AI BUILD',await page.locator('#flat-length').innerText(),requests);
await page.reload();await page.waitForTimeout(300);
assert.ok((await page.locator('#ai-messages').textContent()).includes('Это тестовый ответ'));
console.log('AI HISTORY restored',await page.locator('#flat-length').innerText());
console.log('JS ERRORS',JSON.stringify(errors));assert.equal(errors.length,0)
}finally{await b.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
