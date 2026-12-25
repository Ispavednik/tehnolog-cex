'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../www');
const server=http.createServer((req,res)=>{
 const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.html')?'text/html; charset=utf-8':'application/octet-stream');
 fs.createReadStream(file).pipe(res);
});
function candidate(hash){
 const end={zone:6,at:'end',offset:0},ns={zone:2,at:'start',offset:0},ne={zone:2,at:'end',offset:0};
 const P=(op,u,v)=>({op,u,v});
 const fields=['material','thickness','straight.0','straight.1','straight.2','straight.3','bend.0.radius','bend.0.angle','bend.0.dir','bend.1.radius','bend.1.angle','bend.1.dir','bend.2.radius','bend.2.angle','bend.2.dir','blank.outer'];
 return {schema:'slesar.sheet-candidate/1',photoSha256:hash,sectionId:null,material:'steel',thickness:2,straights:[20,30,40,20],bends:[{radius:3,angle:90,dir:1},{radius:3,angle:90,dir:-1},{radius:3,angle:90,dir:1}],blank:{outer:[P('M',0,0),P('L',end,0),P('L',end,50),P('L',ne,50),P('L',ne,38),P('L',ns,38),P('L',ns,50),P('L',0,50),{op:'Z'}],holes:[]},provenance:fields.map(field=>({field,kind:'drawing',source:'synthetic fixture'})),missing:[],unsupported:[]};
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const b=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}:{});
 try{
 const p=await b.newPage({viewport:{width:390,height:840}});
 const pageErrors=[];p.on('pageerror',e=>pageErrors.push(e.message));
 await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:'+server.address().port+'/')?r.continue():r.abort());
 p.on('dialog',d=>d.accept());
 await p.goto('http://127.0.0.1:'+server.address().port+'/');await p.waitForFunction(()=>document.getElementById('projects-count').textContent==='0');
 const png=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=2000;c.height=1500;const ctx=c.getContext('2d'),img=ctx.createImageData(c.width,c.height);for(let n=0;n<img.data.length;n+=65536)crypto.getRandomValues(img.data.subarray(n,n+65536));for(let n=3;n<img.data.length;n+=4)img.data[n]=255;ctx.putImageData(img,0,0);return c.toDataURL('image/png').split(',')[1]});
 const bytes=Buffer.from(png,'base64'),hash=crypto.createHash('sha256').update(bytes).digest('hex');
 assert(bytes.length>8*1024*1024);console.log('source bytes',bytes.length);
 await p.locator('#photo-file-input').setInputFiles({name:'drawing.png',mimeType:'image/png',buffer:bytes});
 const wk='tehnolog_ceh_workspace_v1';
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'{}').state?.photoRef?.id,wk,{timeout:30000});
 await p.reload();await p.waitForFunction(()=>document.getElementById('photo-thumb').getAttribute('src')?.startsWith('data:image/png;base64,'));
 // Mock provider in the browser: no external network or paid API.
 let seen=[];
 const mc=m=>Array.isArray(m.content)?m.content:[{type:'text',text:String(m.content)}];
 await p.exposeFunction('mockDrawingProvider',async(url,body)=>{
  if(!url.includes('chat/completions')&&!url.includes('generateContent'))throw Error('unexpected mock URL');
  const gem=url.includes('generateContent'),data=JSON.parse(body);
  const images=gem?data.contents.at(-1).parts.filter(x=>x.inline_data).map(x=>'data:'+x.inline_data.mime_type+';base64,'+x.inline_data.data):mc(data.messages.at(-1)).filter(x=>x.type==='image_url').map(x=>x.image_url.url);
  const memoryOnly=JSON.stringify(data).includes('Ранее прочитанный общий чертёж');// original is not duplicated when a reading already exists and the user adds a reference
  if(images.length&&!memoryOnly)assert.equal(crypto.createHash('sha256').update(Buffer.from(images[0].split(',')[1],'base64')).digest('hex'),hash);
  // Fast 2-step flow: step 1 reads the original in plain text (1 image, no JSON);
  // step 2 converts that text to a CAD candidate with NO image attached.
  const preText=gem?data.contents.at(-1).parts.filter(x=>x.text).map(x=>x.text).join(' '):mc(data.messages.at(-1)).filter(x=>x.type==='text').map(x=>x.text).join(' ');
  if(/Прочитай этот чертёж/.test(preText)){
   assert([1,2].includes(images.length),'step 1 sends the original plus at most the user reference');
   seen.push({gem,step:1,count:images.length});
   const reading='Скоба из листа 2 мм: полки 20, 30, 40, 20 мм, три гиба по 90°, радиус 3.';
   return gem?{candidates:[{content:{parts:[{text:reading}]}}]}:{choices:[{message:{content:reading}}]};
  }
  if(!images.length&&/Толщина 2 мм/.test(preText)){
   seen.push({gem,step:2,count:0,needsInput:true});
   const raw=JSON.stringify({schema:'slesar.sheet-needs-input/1',photoSha256:hash,questions:['Укажите длину второй полки']});
   return gem?{candidates:[{content:{parts:[{text:raw}]}}]}:{choices:[{message:{content:raw}}]};
  }
  if(!images.length){
   seen.push({gem,step:2,count:0});
   const cand=gem?JSON.stringify({schema:'slesar.sheet-flat/1',photoSha256:hash,material:'steel',thickness:1.5,length:108.3,width:26,bendLines:[8.7,30.5,74.8,89.7],bends:[-1,1,1,-1].map(dir=>({radius:1.5,angle:90,dir})),holes:[5,21].flatMap(v=>[{u:4,v,diameter:2.7},{u:101.3,v,diameter:2.7}]),foldedSpans:[74,24.5],missing:[],unsupported:[]}):JSON.stringify((()=>{const c=candidate(hash);c.provenance.push({...c.provenance[0]},{field:'thickness',kind:'estimated',source:'alternate reading'},{field:'bends.0.radius',kind:'drawing',source:'unknown alias'});return c;})());
   return gem?{candidates:[{content:{parts:[{text:cand}]}}]}:{choices:[{message:{content:cand}}]};
  }
  if(!gem)assert(mc(data.messages.at(-1)).filter(x=>x.type==='image_url').every(x=>x.image_url.detail==='high'));
  const text=gem?data.contents.at(-1).parts.filter(x=>x.text).map(x=>x.text).join(' '):mc(data.messages.at(-1)).filter(x=>x.type==='text').map(x=>x.text).join(' ');
  const fallback=text.includes('АВТОПОВТОР CAD ПОСЛЕ УТОЧНЕНИЯ'),repair=text.includes('АВТОПРОВЕРКА CAD (шаг 2 из 2)'),clarification=text.includes('Толщина 2 мм'),continuation=text.includes('Предыдущая ошибка локальной CAD-проверки');
  if(fallback){assert.match(text,/Не возвращай slesar.sheet-needs-input\/1/);assert.match(text,/slesar.sheet-section\/1/);assert.match(text,/Укажите длину второй полки/);}
  if(continuation){
   const system=gem?data.systemInstruction.parts.map(x=>x.text).join(' '):data.messages[0].content;
   assert.match(system,/slesar\.sheet-section\/1/);assert.match(text,/Укажите длину второй полки/);
   assert.equal((text.match(/Исходная задача:/g)||[]).length,1);
   assert([2,5].includes(images.length),'retry must retain original plus user reference or automatic crops');
  }else assert.equal(images.length,clarification?2:repair?(text.includes('generated CAD verification sheet')?2:1):5);
  if(repair){
   assert.match(text,/auto_corrected_bend_directions/);
   if(images.length===2){assert.match(text,/generated CAD verification sheet/);
    const png=Buffer.from(images[1].split(',')[1],'base64');assert.equal(png.readUInt32BE(16),1200);assert.equal(png.readUInt32BE(20),700);
    seen.push({gem,count:images.length});return {mockHttpStatus:413};
   }
   assert.doesNotMatch(text,/generated CAD verification sheet/);
  }seen.push({gem,count:images.length});
  if(clarification){
   const text=gem?data.contents.at(-1).parts.filter(x=>x.text).map(x=>x.text).join(' '):mc(data.messages.at(-1)).filter(x=>x.type==='text').map(x=>x.text).join(' ');
   assert.match(text,/Толщина 2 мм/);if(!continuation)assert.match(text,/user-supplied detail/);
   const raw=JSON.stringify({schema:'slesar.sheet-needs-input/1',photoSha256:hash,questions:['Укажите длину второй полки']});
   return {candidates:[{content:{parts:[{text:raw}]}}]};
  }
  if(gem){
   const flat={schema:'slesar.sheet-flat/1',photoSha256:hash,material:'steel',thickness:1.5,length:108.3,width:26,bendLines:[8.7,30.5,74.8,89.7],bends:(repair?[-1,1,1,-1]:[-1,1,-1,1]).map(dir=>({radius:1.5,angle:90,dir})),holes:[5,21].flatMap(v=>[{u:4,v,diameter:2.7},{u:101.3,v,diameter:2.7}]),foldedSpans:[74,24.5],missing:[],unsupported:[]};
   return {candidates:[{content:{parts:[{text:JSON.stringify(flat)}]}}]};
  }
  // OpenAI-compatible mock first asks for clarification, then yields the
  // original valid candidate. This exercises successful automatic recovery.
  if(!fallback){
   const raw=JSON.stringify({schema:'slesar.sheet-needs-input/1',photoSha256:hash,questions:['Укажите длину второй полки']});
   return {choices:[{message:{content:raw}}]};
  }
  const c=candidate(hash);
  // Providers can repeat source annotations or send an imprecise field name.
  c.provenance.push({...c.provenance[0]},{field:'thickness',kind:'estimated',source:'alternate reading'},{field:'bends.0.radius',kind:'drawing',source:'unknown alias'});
  const raw=JSON.stringify(c);
  return gem?{candidates:[{content:{parts:[{text:raw}]}}]}:{choices:[{message:{content:raw}}]};
 });
 await p.evaluate(()=>{const prior=window.fetch;window.fetch=async(url,options)=>{
  const u=String(url);
  if(u.includes('chat/completions')||u.includes('generateContent')){const body=await window.mockDrawingProvider(u,options.body);return new Response(JSON.stringify(body),{status:body.mockHttpStatus||200,headers:{'Content-Type':'application/json'}});}
  if(u.endsWith('/models')){
   const h=new Headers(options.headers),gem=u.includes('generativelanguage.googleapis.com'),second=u.includes('second.invalid');
   if(gem?h.get('x-goog-api-key')!=='gem-key':h.get('Authorization')!=='Bearer '+(second?'second-key':'mock-key'))return new Response('',{status:401});
   const body=gem?{models:[{name:'models/mock-vision',supportedGenerationMethods:['generateContent']}]}:{data:[{id:'mock-vision'},{id:second?'second-model':'first-model'}]};
   return new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});
  }
  return prior(url,options);
 };});
 await p.evaluate(()=>document.getElementById('nav-ai-btn').click());
 await p.waitForFunction(()=>!document.getElementById('ai-settings-toggle').disabled);
 async function openSettings(){if(await p.locator('#ai-config-panel').isHidden())await p.locator('#ai-settings-toggle').click();}
 async function saveSettings(){await p.locator('#ai-save-cfg-btn').click();await p.waitForFunction(()=>document.getElementById('ai-config-panel').hidden,{},{timeout:15000});}
 async function configure(name,url,key,add){
  await openSettings();
  if(add){await p.locator('#ai-provider').selectOption('@new');await p.locator('#ai-provider-name').fill(name);}
  else {await p.locator('#ai-provider').selectOption('@rename');await p.locator('#ai-provider-name').fill(name);}
  await p.locator('#ai-endpoint').fill(url);await p.locator('#ai-key').fill(key);
  await p.locator('#ai-load-models').click();
  await p.waitForFunction(()=>document.getElementById('ai-model-status').textContent.includes('Моделей:'));
  await p.locator('#ai-model').fill('mock-vision');await saveSettings();
 }
 await configure('Мой сервис А','https://mock.invalid/v1','mock-key',false);
 assert.equal(await p.locator('#ai-config-panel select').count(),1);
 assert.equal(await p.locator('#ai-provider-name-wrap').isHidden(),true);
 assert.equal(await p.locator('#ai-config-panel textarea:not(#ai2-shop-rules)').count(),0);
 await p.evaluate(()=>document.getElementById('photo-build-3d').click());
 await p.waitForFunction(()=>document.getElementById('ai-messages').textContent.includes('CAD-предпросмотр подготовлен')||document.getElementById('ai-messages').textContent.includes('Не удалось получить ответ'),{},{timeout:45000});
 let msg=await p.locator('#ai-messages').textContent();console.log('AnyModel:',msg.slice(-500));assert.match(msg,/CAD-предпросмотр подготовлен/);assert.match(msg,/Неоднозначные источники/);assert.equal(seen.length,2);
 assert.match(await p.locator('#ai-journal-list').textContent(),/шаг 1\/2.*оригинал \d+ КБ/s);
 assert.match(await p.locator('#ai-journal-list').textContent(),/шаг 2\/2 \(текст→JSON, без фото\)/);
 await configure('Мой сервис Б','https://second.invalid/v1','second-key',true);
 // Two independent custom providers appear in exactly one selector.
 await openSettings();
 await p.locator('#ai-provider').selectOption({label:'Мой сервис А'});
 assert.equal(await p.locator('#ai-endpoint').inputValue(),'https://mock.invalid/v1');
 assert.equal(await p.locator('#ai-key').inputValue(),'mock-key');
 await saveSettings();
 await p.locator('#ai-model-open').click();
 assert.equal(await p.locator('[data-model="first-model"]').count(),1);
 assert.equal(await p.locator('[data-model="second-model"]').count(),0);
 await p.locator('#ai-model-open').click();
 await openSettings();
 await p.locator('#ai-endpoint').fill('https://other.invalid/v1');
 assert.equal(await p.locator('#ai-key').inputValue(),'');
 await p.locator('#ai-provider').selectOption({label:'Мой сервис Б'});
 assert.equal(await p.locator('#ai-key').inputValue(),'second-key');
 await saveSettings();
 await p.locator('#ai-model-open').click();
 assert.equal(await p.locator('[data-model="second-model"]').count(),1);
 assert.equal(await p.locator('[data-model="first-model"]').count(),0);
 await p.locator('#ai-model-open').click();
 await configure('Gemini','https://generativelanguage.googleapis.com/v1beta','gem-key',true);
 await p.evaluate(()=>document.getElementById('ai-build-drawing').click());
 await p.waitForFunction(()=>document.querySelectorAll('[data-save-cad]').length===2||document.getElementById('ai-messages').textContent.includes('Не удалось получить ответ'),{},{timeout:45000});
 msg=await p.locator('#ai-messages').textContent();console.log('Gemini:',msg.slice(-500));assert(!msg.includes('Не удалось получить ответ'));assert.match(msg,/108.30 × 26.00 мм/);assert.match(msg,/гибов: 4 · вырезов: 4/);assert.doesNotMatch(msg,/CAD локально исправил направления/);assert.equal(seen.length,4,JSON.stringify(seen)+' '+await p.locator('#ai-journal-list').textContent());
 await p.locator('#ai-gallery-input').setInputFiles({name:'detail.png',mimeType:'image/png',buffer:bytes});
 await p.waitForFunction(()=>document.getElementById('ai-attachments').textContent.includes('detail.png'));
 await p.evaluate(()=>{document.getElementById('ai-vision-confirm').checked=true;});
 await p.locator('#ai-input').fill('Построй скобу целиком. Все виды, разрезы и развёртку рассматривай как изображения одной детали. Сопоставь проекции. Толщина 2 мм.');
 await p.locator('#ai-send-btn').click();
 await p.waitForFunction(()=>document.getElementById('ai-messages').textContent.includes('Ответ получен, но чертёж требует уточнения'),{},{timeout:45000});
 assert.match(await p.locator('#ai-messages').textContent(),/Укажите длину второй полки/);
 assert.match(await p.locator('[data-build-retry]').last().textContent(),/Исправить/);
 assert.equal(await p.locator('[data-save-cad]').count(),2);
 // Fast 2-step flow, one direct request per step and no automatic retries.
 assert.deepEqual(seen,[{gem:false,step:1,count:1},{gem:false,step:2,count:0},{gem:true,step:1,count:1},{gem:true,step:2,count:0},{gem:true,step:1,count:1},{gem:true,step:2,count:0,needsInput:true}]);
 // Both a short continuation and the retry button must invoke the CAD Bridge
 // on the same original, without repeatedly nesting the original task.
 await p.locator('#ai-input').fill('Продолжи');
 await p.locator('#ai-send-btn').click();
 await p.waitForFunction(()=>document.querySelectorAll('[data-build-retry]').length>=2,{},{timeout:45000});
 assert.equal(seen.length,8);
 await p.locator('[data-build-retry]').last().click();
 await p.waitForFunction(()=>document.querySelectorAll('[data-build-retry]').length>=3,{},{timeout:45000});
 assert.equal(seen.length,9);
 assert.equal(await p.locator('[data-save-cad]').count(),2);

 assert.equal(await p.evaluate(k=>Boolean(JSON.parse(localStorage.getItem(k)).state.sheetCadDocument),wk),false);
 // Confirmation must replace the active engineering geometry in the normal constructor.
 await p.locator('[data-save-cad]').last().click();
 await p.waitForFunction(()=>document.getElementById('ai-drawer').hidden&&document.getElementById('cad-params-meta').textContent.includes('t=1.5 '));
 assert.equal(await p.locator('.cad-primary').isVisible(),true);
 assert.equal(await p.locator('#sheet-cad-card').count(),0);
 assert.equal(await p.locator('#open-saved-cad').count(),0);
 assert.match(await p.locator('#flat-length').textContent(),/108.30/);
 assert.equal(await p.locator('#thickness').inputValue(),'1.5');
 assert.equal(await p.locator('#part-width').inputValue(),'26');
 assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.prepared.blank.holes.length,wk),4);
 assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.manufacturingVerified,wk),false);
 assert.equal(await p.evaluate(()=>{const c=document.getElementById('canvas-3d');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0);}),true);
 await p.locator('[data-cadmode="2d"]').click();
 assert.match(await p.locator('#section-preview').textContent(),/Сечение/);
 assert.equal(await p.locator('#flat-preview path[fill-rule="evenodd"]').count(),1);
 assert.equal(await p.locator('#section-preview [data-section-straight]').count(),5);
 assert.equal(await p.locator('#section-preview [data-section-bend]').count(),4);
 await p.locator('#flat-mark-mode').selectOption('both');
 await p.locator('#flat-mark-edge').selectOption('left');
 assert.match(await p.locator('#flat-preview').textContent(),/8.70/);
 assert.match(await p.locator('#flat-mark-values').textContent(),/Конец заготовки/);
 await p.locator('#flat-mark-edge').selectOption('right');
 assert.match(await p.locator('#flat-preview').textContent(),/18.60/);
 await p.locator('#flat-mark-mode').selectOption('edge');
 assert.doesNotMatch(await p.locator('#flat-preview').textContent(),/Цепь/);
 await p.locator('#flat-mark-mode').selectOption('chain');
 assert.match(await p.locator('#flat-preview').textContent(),/Цепь/);
 assert.equal(await p.locator('#flat-preview path[fill-rule="evenodd"]').count(),1);

 // Actual editable fields on the imported section, not just text labels.
 const dim=(kind,i)=>p.locator('#section-preview [data-cad-dim="'+kind+'"][data-index="'+i+'"]');
 const savedGeometry=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.prepared,wk);
 const beforeEdit=await savedGeometry();
 await dim('length',2).fill('51,00');await dim('length',2).press('Enter');
 await p.waitForFunction(k=>{const z=JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.prepared.plan.zones.filter(z=>z.kind==='straight')[2];return Math.abs(z.end-z.start-45)<1e-8;},wk);
 let edited=await savedGeometry();
 assert(edited.blank.length>beforeEdit.blank.length);assert.equal(edited.blank.holes.length,4);
 const span=r=>Math.max(...r.map(q=>q.u))-Math.min(...r.map(q=>q.u));
 edited.blank.holes.forEach((h,i)=>assert(Math.abs(span(h)-span(beforeEdit.blank.holes[i]))<1e-8));
 await p.evaluate(()=>document.getElementById('acc-shape').hidden=false);
 await p.locator('[data-cad-edit-angle="1"]').fill('95');await p.locator('#drawing-bend-apply').click();
 await p.waitForFunction(k=>Math.abs(JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.prepared.plan.zones.filter(z=>z.kind==='bend')[1].alpha*180/Math.PI-95)<1e-8,wk);
 await p.locator('[data-cad-edit-radius="1"]').fill('2.1');await p.locator('#drawing-bend-apply').click();
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.prepared.plan.zones.filter(z=>z.kind==='bend')[1].r===2.1,wk);
 await p.locator('#sketch-undo').click();
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.prepared.plan.zones.filter(z=>z.kind==='bend')[1].r===1.5,wk);
 assert.equal((await savedGeometry()).blank.holes.length,4);
 await p.locator('#sketch-undo').click();await p.locator('#sketch-undo').click();
 await p.waitForFunction(k=>Math.abs(JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.prepared.blank.length-108.3)<1e-8,wk);
 await p.evaluate(()=>{const s=document.getElementById('acc-sheet');s.hidden=false;});
 await p.locator('#thickness').fill('1.6');await p.locator('#thickness').press('Tab');
 await p.waitForFunction(()=>document.getElementById('cad-params-meta').textContent.includes('t=1.6 '));
 assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.prepared.plan.t,wk),1.6);
 assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).state.sheetCadDocument.prepared.blank.holes.length,wk),4);
 // Simulate the old application's stale manual-workspace flag before reopening.
 await p.evaluate(k=>{const w=JSON.parse(localStorage.getItem(k));w.state.cadWorkspace='manual';localStorage.setItem(k,JSON.stringify(w));},wk);
 await p.reload();
 await p.waitForFunction(()=>document.getElementById('cad-params-meta').textContent.includes('t=1.6 '));
 assert.equal(await p.locator('.cad-primary').isVisible(),true);
 assert.equal(await p.locator('#drawing-bend-parameters').count(),1);
 assert.equal(await p.locator('[data-cad-edit-radius]').count(),4);
 assert.equal(await p.locator('#sheet-cad-card').count(),0);
 await p.evaluate(()=>document.getElementById('nav-ai-btn').click());
 await p.waitForFunction(()=>!document.getElementById('ai-settings-toggle').disabled);
 await openSettings();
 const labels=await p.locator('#ai-provider option').allTextContents();
 for(const name of ['Мой сервис А','Мой сервис Б','Gemini'])assert(labels.includes(name),name);
 // The browser deliberately never persists API keys; names and model IDs remain.
 await p.locator('#ai-provider').selectOption({label:'Мой сервис Б'});
 assert.equal(await p.locator('#ai-endpoint').inputValue(),'https://second.invalid/v1');
 assert.equal(await p.locator('#ai-model').inputValue(),'mock-vision');
 assert.equal(await p.locator('#ai-key').inputValue(),'');
 assert.deepEqual(pageErrors,[]);
 console.log('PASS: actual UI buttons, restored original >8 MiB, full AnyModel and Gemini payloads, CAD preview without applying');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});

