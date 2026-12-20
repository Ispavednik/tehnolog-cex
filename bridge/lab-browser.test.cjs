'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {chromium}=require('playwright');
const B=require('./drawing-cad.js');
const original='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/2ioAAAAASUVORK5CYII=';
test('standalone browser preview works at phone width',async()=>{
 const root=path.resolve(__dirname,'..');
 const routes=new Set(['/bridge/lab.html','/bridge/drawing-cad.js','/cad/sheet-core.js']);
 const server=http.createServer((req,res)=>{
   if(!routes.has(req.url)){res.writeHead(404);res.end();return;}
   res.setHeader('Content-Type',req.url.endsWith('.js')?'text/javascript':'text/html; charset=utf-8');
   res.end(fs.readFileSync(path.join(root,req.url)));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const hash=await B.hashOriginal(original);
  const last={zone:2,at:'end',offset:0};
  const candidate={schema:'slesar.sheet-candidate/1',photoSha256:hash,sectionId:'test',material:'steel',thickness:2,straights:[40,50],bends:[{radius:3,angle:90,dir:1}],blank:{outer:[{op:'M',u:0,v:0},{op:'L',u:last,v:0},{op:'L',u:last,v:55},{op:'L',u:0,v:55},{op:'Z'}],holes:[{kind:'circle',u:20,v:20,diameter:10}]},provenance:[],missing:[],unsupported:[]};
  const evidence={schema:'slesar.drawing-evidence/1',image:{sha256:hash},regions:[{id:'test',role:'section',bbox:[0,0,100,100],section_trace:{status:'candidate_open_chain',candidate_bends:1,turns_in_image:['clockwise_in_image']}}]};
  await page.goto('http://127.0.0.1:'+server.address().port+'/bridge/lab.html');
  await page.locator('#photo').setInputFiles({name:'original.png',mimeType:'image/png',buffer:Buffer.from(original.split(',')[1],'base64')});
  await page.locator('#evidence').setInputFiles({name:'evidence.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(evidence))});
  await page.locator('#candidate').setInputFiles({name:'candidate.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate))});
  await page.locator('#build').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Полей без источника или с оценкой'));
  assert.match(await page.locator('#status').innerText(),/гибов 1 · вырезов 1/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  for(const id of ['flat','fold']){
   assert.ok(await page.locator('#'+id).evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)));
  }
  const before=await page.locator('#fold').evaluate(c=>c.toDataURL());
  await page.locator('#fraction').fill('0');
  assert.equal(await page.locator('#pct').innerText(),'0%');
  assert.notEqual(before,await page.locator('#fold').evaluate(c=>c.toDataURL()));
  candidate.photoSha256='f'.repeat(64);
  await page.locator('#candidate').setInputFiles({name:'stale.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(candidate))});
  await page.locator('#build').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Не построено'));
  assert.ok(await page.locator('#fraction').isDisabled());
  assert.deepEqual(errors,[]);
 }finally{
  if(browser)await browser.close();
  await new Promise(r=>server.close(r));
 }
});
