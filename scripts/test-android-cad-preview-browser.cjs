'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../www');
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
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>localStorage.setItem('tehnolog_ceh_ai_v2',JSON.stringify({provider:'openai',endpoint:'https://cad-test.invalid/v1',model:'test',apiKey:'mock',applyMode:'auto',contextMode:'project'})));
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/2ioAAAAASUVORK5CYII=','base64'),digest=crypto.createHash('sha256').update(png).digest('hex');
 const candidate={schema:'slesar.sheet-candidate/1',photoSha256:digest,sectionId:null,material:'steel',thickness:2,straights:[35,40,35,30],bends:[{radius:2,angle:90,dir:1},{radius:3,angle:90,dir:-1},{radius:4,angle:90,dir:-1}],
 blank:{outer:[{op:'M',u:0,v:0},{op:'L',u:{zone:6,at:'end',offset:0},v:0},{op:'L',u:{zone:6,at:'end',offset:0},v:55},{op:'L',u:0,v:55},{op:'L',u:0,v:34},{op:'L',u:15,v:34},{op:'L',u:15,v:21},{op:'L',u:0,v:21},{op:'Z'}],holes:[{kind:'circle',u:{zone:2,at:'mid',offset:0},v:27.5,diameter:8}]},provenance:[],missing:['Check dimensions'],unsupported:[]};
 let calls=0;
 await page.route('https://cad-test.invalid/v1/chat/completions',async(route)=>{
   calls++;const data=route.request().postDataJSON();
   assert.match(data.messages[0].content,new RegExp(digest));
   assert.equal(data.messages[1].content[1].image_url.url,'data:image/png;base64,'+png.toString('base64'));
   await route.fulfill({json:{choices:[{message:{content:JSON.stringify(candidate)}}]}});
 });
 // No other external requests or paid API usage in the test.
 await page.route('https://**/*',route=>route.request().url().startsWith('https://cad-test.invalid/')?route.fallback():route.abort());
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 await page.waitForFunction(()=>window.SlesarAndroidCAD&&document.getElementById('ai-model').value==='test');
 await page.locator('#photo-file-input').setInputFiles({name:'test.png',mimeType:'image/png',buffer:png});
 await page.waitForFunction(()=>document.getElementById('photo-thumb').src.startsWith('data:image/png;base64,'));
 await page.locator('#ai-mode-toggle').click();
 const geometry=()=>page.evaluate(()=>{const p=JSON.parse(localStorage.getItem('tehnolog_ceh_workspace_v1')).state;return JSON.stringify([p.profile,p.thickness,p.radius,p.custom,p.segments,p.box,p.plate,p.faceFeatures]);});
 const before=await geometry();
 await page.locator('#ai-input').fill('Построй CAD-предпросмотр по чертежу.');
 await page.locator('#ai-send-btn').click();
 await page.locator('#ai-messages svg[aria-label="3D-макет"]').waitFor({timeout:15000});
 assert.equal(calls,1);assert.equal(await geometry(),before);
 assert.equal(await page.locator('#ai-messages svg[aria-label="Развёртка"]').count(),1);
 assert.equal(await page.locator('#ai-messages svg[aria-label="3D-макет"]').count(),1);
 assert.equal(await page.locator('#ai-messages [data-apply-msg]').count(),0);
 assert(await page.evaluate(()=>{const w=document.getElementById('ai-messages');return w.scrollWidth<=w.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1;}));
 assert(!await page.evaluate(()=>localStorage.getItem('tehnolog_ceh_workspace_v1').includes('<svg')));
 await page.reload();await page.waitForFunction(()=>document.getElementById('ai-messages').textContent.includes('CAD-предпросмотр'));
 assert.equal(await page.locator('#ai-messages svg[aria-label="3D-макет"]').count(),0);
 assert.equal(await geometry(),before);assert.equal(calls,1);assert.deepEqual(errors,[]);
 console.log('PASS: actual mobile browser, mock provider, original SHA-256, 3-bend notch and hole, flat + 3D preview, no overflow, no apply and no persisted mesh');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
