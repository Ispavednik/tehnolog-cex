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
await page.locator('[data-nav="bending"]').click();await page.locator('#save-project-btn').click();await page.locator('#project-name-input').fill('AUDIT BOX');await page.locator('#confirm-save-project-btn').click();console.log('SAVE',await page.locator('#projects-count').innerText());if(await page.locator('#close-projects-btn').isVisible())await page.locator('#close-projects-btn').click();await page.reload();await page.waitForTimeout(350);console.log('RELOAD',await page.locator('#projects-count').innerText(),await page.locator('#project-meta').innerText(),await page.locator('#flat-length').innerText());await page.locator('[data-nav="tolerances"]').click();console.log('TOL',await page.locator('#tol-kpis').innerText());await page.locator('[data-nav="taps"]').click();console.log('TAPS',await page.locator('#tap-tbody tr').count());console.log('JS ERRORS',JSON.stringify(errors));assert.equal(errors.length,0)
}finally{await b.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
