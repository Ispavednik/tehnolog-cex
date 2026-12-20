// Lightweight DOM/bridge harness; no microphone or provider traffic.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const C=require('../www/composer-core.js');
class Element{
 constructor(){this.value='';this.hidden=false;this.disabled=false;this.checked=false;this.children=[];this.events={};}
 addEventListener(n,cb){(this.events[n] ||= []).push(cb);}
 async fire(n,extra={}){for(const cb of this.events[n]||[])await cb({target:this,preventDefault(){},...extra});}
 replaceChildren(){this.children=[];}append(x){this.children.push(x);}setAttribute(){}removeAttribute(n){delete this[n];}focus(){}click(){return this.fire('click');}
}
(async()=>{
 const nodes=new Map();const el=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
 let callback,calls=[],id,stops=0,sendOK=true,draft='',deferred=null;
 const plugin={async addListener(_name,cb){callback=cb;return{remove(){}};},async start(x){id=x.sessionId;},async stop(x){assert.equal(x.sessionId,id);stops++;},async cancel(){}};
 const win={TechnoComposer:C,Capacitor:{isNativePlatform:()=>true,registerPlugin:()=>plugin}};
 class MockImage{constructor(){this.width=10;this.height=10;}set src(_){this.onload();}}
 const box={window:win,document:{getElementById:el,createElement:tag=>tag==='canvas'?{getContext:()=>({fillRect(){},drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,AAAA'}:new Element()},Date,URL:{createObjectURL:()=> 'blob:mock',revokeObjectURL(){}},Image:MockImage,FileReader:class{readAsDataURL(){this.result="data:image/jpeg;base64,AAAA";this.onload()}},TextDecoder};
 vm.createContext(box);vm.runInContext(fs.readFileSync(path.join(__dirname,'../www/composer-ui.js'),'utf8'),box);
 const api=win.bindTechnoComposer({getPhoto:()=> 'data:image/jpeg;base64,AAAA',onDraft:t=>{draft=t;},send:async(text,files,accept)=>{calls.push({text,files});accept();return deferred?await deferred:sendOK;}});
 el('ai-input').value='полка';await el('ai-mic-btn').fire('click');
 callback({sessionId:id,type:'partial',text:'45'});assert.equal(draft,'полка 45');
 await el('ai-voice-stop').fire('click');callback({sessionId:id,type:'final',text:'45 мм'});
 assert.equal(el('ai-input').value,'полка 45 мм');assert.equal(calls.length,0);
 await el('ai-mic-btn').fire('click');await el('ai-send-btn').fire('click');const event={sessionId:id,type:'final',text:'проверь'};
 callback(event);callback(event);await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,1);assert.equal(calls[0].text,'полка 45 мм проверь');assert.equal(stops,2);assert.equal(el('ai-input').value,'');
 el('ai-gallery-input').files=[{name:'photo.jpg',type:'image/jpeg',size:100}];await el('ai-gallery-input').fire('change');await new Promise(r=>setImmediate(r));api.stagePrompt('Фото');await el('ai-send-btn').fire('click');assert.equal(calls.length,1,'vision not confirmed');
 el('ai-vision-confirm').checked=true;sendOK=false;await el('ai-send-btn').fire('click');assert.equal(calls.length,2);assert.equal(calls[1].files.length,1);assert.equal(el('ai-input').value,'Фото');
 assert.equal(el('ai-attachments').hidden,false);
 api.resetProject('новый черновик');assert.equal(el('ai-attachments').hidden,true);assert.equal(draft,'новый черновик');
 sendOK=true;await el('ai-send-btn').fire('click');assert.equal(calls[2].files.length,0);
 // Accepted requests clear immediately, failed requests restore; late results cannot overwrite a new project.
 let finish;deferred=new Promise(r=>{finish=r;});api.stagePrompt('Немедленно очистить');
 let pending=el('ai-send-btn').fire('click');assert.equal(el('ai-input').value,'');assert.equal(draft,'');
 finish(false);await pending;assert.equal(el('ai-input').value,'Немедленно очистить');
 deferred=new Promise(r=>{finish=r;});pending=el('ai-send-btn').fire('click');assert.equal(el('ai-input').value,'');
 api.resetProject('Другой проект');finish(false);await pending;assert.equal(el('ai-input').value,'Другой проект');
 console.log('PASS: composer mock bridge integration, explicit voice send once, photo confirmation, error retry, project isolation');
})().catch(e=>{console.error(e);process.exitCode=1;});
