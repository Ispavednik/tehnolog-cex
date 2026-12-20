const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const root=path.resolve(__dirname,'../www');
const appSource=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.match(appSource,/addEventListener\('click',\s*async function \(e\)/,'CAD confirmation handler must await asynchronous actions');
assert.match(appSource,/await window\.SlesarDrawingCadRuntime\.applyDraft\(/,'CAD save must await freshness validation before reading the document');
assert.match(appSource,/C\.openAiContent\(user,\[\],C\.originalImageAttachment\(originalImage\)\)/,'CAD provider must send the saved project image as a validated image attachment');
assert.match(appSource,/C\.geminiParts\(user,\[\],C\.originalImageAttachment\(originalImage\)\)/,'Gemini CAD provider must send the saved project image as a validated image attachment');
assert.match(appSource,/D\.detailImages\(originalAttachment,C\)/,'CAD vision request must create high-resolution drawing detail crops');
assert.match(appSource,/C\.openAiContent\(user,visionAttachments,originalAttachment\)/,'OpenAI-compatible CAD request must include detail crops and preserve the original image');
assert.match(appSource,/C\.geminiParts\(user,visionAttachments,originalAttachment\)/,'Gemini CAD request must include detail crops and preserve the original image');
const server=http.createServer((req,res)=>{
 const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.html')?'text/html; charset=utf-8':'application/octet-stream');
 fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
 try{
  const page=await browser.newPage({viewport:{width:390,height:840},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.waitForSelector('[data-prof="C"]',{state:'attached'});
  assert.equal(await page.evaluate(()=>typeof window.SlesarDrawingCadRuntime?.createDraft),'function','CAD runtime must load in the Android web bundle');
  assert.equal(await page.evaluate(()=>typeof window.SlesarDrawingCAD?.requestCandidate),'function','CAD provider bridge must load in the browser');
  assert.equal(await page.locator('#sheet-cad-card').count(),1,'saved CAD document panel must exist in the main workspace');
  assert.equal(await page.locator('#sheet-cad-notes').count(),1,'saved CAD panel must expose uncertainty and unsupported-feature notes');
  assert.equal(await page.locator('#sheet-cad-edit-apply').count(),1,'saved CAD panel must provide manual parameter refinement');
  assert.equal(await page.locator('#sheet-cad-edit-bends').count(),1,'bend refinement controls must be available');
  assert.equal(await page.locator('#sheet-cad-edit-material').count(),1,'material refinement control must be available');
  assert.equal(await page.locator('#sheet-cad-edit-thickness').count(),1,'thickness refinement control must be available');
  assert.equal(await page.locator('#sheet-cad-card').isHidden(),true,'saved CAD panel stays hidden until a draft is explicitly confirmed');
  await page.evaluate(()=>{document.querySelector('[data-prof="C"]').click();document.querySelector('[data-cadmode="2d"]').click()});
  const angle=page.locator('#section-preview [data-cad-dim="angle"]').first();
  await angle.fill('80');await angle.press('Enter');
  await page.waitForFunction(()=>document.querySelector('#section-preview [data-cad-dim="angle"]').value.replace(',','.')==='80.0');
  // Model a WebView firing change during the native innerHTML child-removal operation.
  // Old code synchronously re-entered the setter; this deliberately throws on such a write.
  const result=await page.evaluate(()=>{
   const el=document.getElementById('section-preview'),desc=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
   let busy=false,triggered=false,nested=false;
   Object.defineProperty(el,'innerHTML',{configurable:true,get(){return desc.get.call(this)},set(html){
    if(busy){nested=true;throw new DOMException('Nested child replacement','NotFoundError');}
    busy=true;
    try{if(!triggered){triggered=true;const field=this.querySelector('[data-cad-dim="angle"]');field.value='75';field.dispatchEvent(new Event('change',{bubbles:true}));}desc.set.call(this,html);}finally{busy=false;}
   }});
   document.querySelector('[data-dimmode="outer"]').click();
   return {triggered,nested};
  });
  assert.deepEqual(result,{triggered:true,nested:false});
  await page.waitForFunction(()=>document.querySelector('#section-preview [data-cad-dim="angle"]').value.replace(',','.')==='75.0');
  await page.evaluate(()=>{delete document.getElementById('section-preview').innerHTML;document.getElementById('open-simulation').click()});
  await page.waitForFunction(()=>!document.getElementById('view-simulation').hidden&&document.getElementById('machine-stage').options.length>1);
  await page.evaluate(()=>{const s=document.getElementById('machine-stage');window.testOption=s.options[0];s.focus();});
  await page.locator('#machine-stage').selectOption('1');
  await page.waitForFunction(()=>document.getElementById('machine-stage').value==='1');
  for(let i=0;i<5;i++){
   await page.evaluate(i=>{const e=document.getElementById('machine-progress');e.value=20*i;e.dispatchEvent(new Event('input',{bubbles:true}));},i);
   assert(await page.evaluate(()=>document.getElementById('machine-stage').options[0]===window.testOption));
  }
  assert.equal(await page.locator('#machine-stage').inputValue(),'1');
  await page.evaluate(()=>document.getElementById('simulation-back').click());
  await page.waitForFunction(()=>!document.getElementById('view-bending').hidden);
  assert.equal((await page.locator('#section-preview [data-cad-dim="angle"]').first().inputValue()).replace(',','.'),'75.0');
  assert.deepEqual(errors,[]);assert(await page.locator('#boot-error').isHidden());
  console.log('PASS: mobile Chromium inline angle commit, injected reentrant removal, stable select options, stage selection, progress and return to drawing');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
