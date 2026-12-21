const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../www');
const server=http.createServer((req,res)=>{
 const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.html')?'text/html; charset=utf-8':'application/octet-stream');
 fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const b=await chromium.launch();
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'drawing-original-'));
 try{
 const p=await b.newPage({viewport:{width:390,height:840},acceptDownloads:true});
 // Reopening a saved project must discard the deliberately cleared working
 // drawing, not save the clearing over the original project.
 p.on('dialog',d=>d.message().startsWith('Есть несохранённые изменения.')?d.dismiss():d.accept());
 await p.goto('http://127.0.0.1:'+server.address().port+'/');await p.waitForFunction(()=>document.getElementById('projects-count').textContent==='0');
 // Create a large valid PNG test fixture; random pixels prevent lossless compression below the old storage limit.
 const png=await p.evaluate(()=>{let c=document.createElement('canvas');c.width=1800;c.height=1400;const x=c.getContext('2d'),i=x.createImageData(c.width,c.height);for(let n=0;n<i.data.length;n+=65536)crypto.getRandomValues(i.data.subarray(n,n+65536));for(let n=3;n<i.data.length;n+=4)i.data[n]=255;x.putImageData(i,0,0);return c.toDataURL('image/png').split(',')[1]});
 const bytes=Buffer.from(png,'base64');assert(bytes.length>5*1024*1024);
 const expected=crypto.createHash('sha256').update(bytes).digest('hex');
 const photoHash=()=>p.evaluate(async()=>{const data=document.getElementById('photo-thumb').src.split(',')[1];if(!data)return '';const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')});
 const wk='tehnolog_ceh_workspace_v1',pk='tehnolog_ceh_projects_v2';
 await p.locator('#photo-file-input').setInputFiles({name:'original.png',mimeType:'image/png',buffer:bytes});
 const workspaceId=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)||'{}').state?.photoRef?.id,wk);
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)||'{}').state?.photoRef?.id,wk,{timeout:30000});
 assert.equal(await photoHash(),expected);const first=await workspaceId();
 assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).state.photoDataUrl,wk),'');
 await p.evaluate(()=>{document.getElementById('save-project-btn').click();document.getElementById('project-name-input').value='Original PNG';document.getElementById('confirm-save-project-btn').click()});
 assert.equal(await p.evaluate(k=>JSON.parse(localStorage.getItem(k))[0].state.photoDataUrl,pk),'');
 await p.reload();await p.waitForFunction(()=>document.getElementById('photo-thumb').getAttribute('src')?.startsWith('data:image/png;base64,'));
 assert.equal(await photoHash(),expected);
 await p.evaluate(()=>document.getElementById('clear-photo-btn').click());await p.waitForFunction(k=>!JSON.parse(localStorage.getItem(k)).state.photoRef,wk);
 await p.evaluate(()=>{document.getElementById('open-projects-btn').click();document.querySelector('[data-loadproj]').click()});
 await p.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).state.photoRef?.id,wk);assert.equal(await photoHash(),expected);
 const download=p.waitForEvent('download');await p.evaluate(()=>document.getElementById('export-json-btn').click());const dl=await download,exported=path.join(tmp,'backup.json');await dl.saveAs(exported);
 const data=JSON.parse(fs.readFileSync(exported,'utf8'));assert.equal(data[0].state.photoDataUrl,'data:image/png;base64,'+png);assert(!data[0].state.photoRef);
 await p.locator('#import-json-input').setInputFiles(exported);await p.waitForFunction(({pk,first})=>JSON.parse(localStorage.getItem(pk))[0].state.photoRef?.id>first,{pk,first});
 await p.evaluate(()=>{document.getElementById('open-projects-btn').click();document.querySelector('[data-loadproj]').click()});
 await p.waitForFunction(({wk,first})=>JSON.parse(localStorage.getItem(wk)).state.photoRef?.id>first,{wk,first});assert.equal(await photoHash(),expected);
 const result=await p.evaluate(()=>{const C=TechnoComposer,photo=document.getElementById('photo-thumb').src,a={kind:'image',name:'test.png',dataUrl:photo};const open=C.openAiContent('test',[],a),gem=C.geminiParts('test',[],a);return{open:open[1].image_url.url===photo,mime:gem[1].inline_data.mime_type,same:gem[1].inline_data.data===photo.split(',')[1]}});
 assert.deepEqual(result,{open:true,mime:'image/png',same:true});
 const regions=await p.evaluate(async()=>{const c=document.createElement('canvas');c.width=1200;c.height=800;const ctx=c.getContext('2d');ctx.fillStyle='#f00';ctx.fillRect(0,0,600,400);ctx.fillStyle='#0f0';ctx.fillRect(600,0,600,400);ctx.fillStyle='#00f';ctx.fillRect(0,400,600,400);ctx.fillStyle='#fff';ctx.fillRect(600,400,600,400);const original=c.toDataURL('image/png'),photo={kind:'image',name:'full.png',dataUrl:original},tiles=await TechnoDrawing.detailImages(photo,TechnoComposer);const sizes=[];for(const tile of tiles){const im=new Image();im.src=tile.dataUrl;await im.decode();sizes.push([im.naturalWidth,im.naturalHeight]);}const payload=TechnoComposer.openAiContent('read',tiles,photo);return{sizes,unchanged:payload[1].image_url.url===original,count:payload.length};});
 assert.deepEqual(regions,{sizes:[[780,520],[780,520],[780,520],[780,520]],unchanged:true,count:6});
 const large=await p.evaluate(async()=>{const c=document.createElement('canvas');c.width=3000;c.height=3000;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,3000,3000);x.fillStyle='#000';for(let n=0;n<3000;n+=80){x.fillRect(n,0,2,3000);x.fillRect(0,n,3000,2);}const original=c.toDataURL('image/jpeg',.9),tiles=await TechnoDrawing.detailImages({kind:'image',name:'large.jpg',dataUrl:original},TechnoComposer);return{count:tiles.length,mime:tiles.map(t=>t.dataUrl.slice(0,t.dataUrl.indexOf(';'))),sizes:await Promise.all(tiles.map(async t=>{const im=new Image();im.src=t.dataUrl;await im.decode();return[im.naturalWidth,im.naturalHeight]}))};});
 assert.equal(large.count,4,'high-resolution phone image above 8 MP must receive detail crops');assert.deepEqual(large.sizes,[[1950,1950],[1950,1950],[1950,1950],[1950,1950]]);assert(large.mime.every(x=>x==='data:image/jpeg'));
 console.log('PASS: original PNG SHA-256 across upload/restart/project reopen/export/import, original MIME and unmodified provider payloads; '+bytes.length+' bytes');
 }finally{await b.close();fs.rmSync(tmp,{recursive:true,force:true});server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
