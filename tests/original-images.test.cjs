const assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const C=require('../www/composer-core.js'),D=require('../www/project-drawing.js');
const input=Buffer.alloc(6*1024*1024,123);
const payload=input.toString('base64');
const read=async(mime,extension)=>{
 const url='data:'+mime+';base64,'+payload;
 class Reader{readAsDataURL(){this.result=url;this.onload();}}
 const data=await C.readOriginal({name:'drawing.'+extension,type:mime,size:input.length},Reader);
 assert.equal(data,url);assert.equal(C.imageMime(data),mime);
 const a={kind:'image',name:'drawing.'+extension,dataUrl:data};
 assert.equal(C.openAiContent('Read',[],a)[1].image_url.url,url);
 assert.equal(C.geminiParts('Read',[],a)[1].inline_data.mime_type,mime);
 assert.equal(C.geminiParts('Read',[],a)[1].inline_data.data,payload);
};
(async()=>{
for(const [mime,extension] of [['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']])await read(mime,extension);
const data='data:image/png;base64,'+payload,ref={id:1,key:D.key(data)};
let s={photoDataUrl:data,photoRef:ref,drawingMemory:{photoKey:ref.key,text:'memory'}};
const saved=D.snapshotPhoto(s);assert.equal(saved.photoDataUrl,'');assert.equal(saved.photoRef,ref);assert.equal(D.memoryFor(saved).text,'memory');
assert.equal(D.plan(s,'Построй проект по чертежу.').photo.dataUrl,data);
assert.equal(D.plan(s,'Построй проект по чертежу.').photo.name,'Чертёж проекта.png');
D.replacePhoto(s,'');assert.equal(s.photoRef,null);assert.equal(s.drawingMemory,null);
await assert.rejects(C.readOriginal({type:'image/png',name:'big.png',size:C.MAX_IMAGE+1},class{}),/25 МБ/);
await assert.rejects(D.storeOriginal(null,data),/Хранилище/);
assert.equal(C.imageMime('data:image/png;base64,AA=A'),null);
assert.equal(C.imageMime('data:image/svg+xml;base64,AAAA'),null);
for(const f of ['composer-ui.js','index.html']){
 const source=fs.readFileSync(path.join(__dirname,'../www',f),'utf8');
 assert(!source.includes("toDataURL('image/jpeg'"),f+' still recompresses images');
}
console.log('PASS: lossless 6 MiB JPEG/PNG/WebP payloads, original MIME, preserved references, legacy-compatible drawing memory, oversize rejection');
})().catch(e=>{console.error(e);process.exitCode=1});
