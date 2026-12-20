(function(root,factory){const c=factory();if(typeof module==='object'&&module.exports)module.exports=c;else root.TechnoDrawing=c;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const MAX_MEMORY=7000, MAX_PHOTO_LENGTH=1200000;
 function key(photo){
   if(typeof photo!=='string'||!photo)return '';
   let h=2166136261;for(let i=0;i<photo.length;i++){h^=photo.charCodeAt(i);h=Math.imul(h,16777619);}
   return photo.length+':'+(h>>>0).toString(16);
 }
 function memoryFor(state){
   const m=state.drawingMemory,k=key(state.photoDataUrl);
   return k&&m&&m.photoKey===k&&typeof m.text==='string'&&m.text.trim()&&m.text.length<=MAX_MEMORY?m:null;
 }
 function isBuildRequest(q){
   const text=String(q||'');
   return /(?:построй|построить|создай|создать|сделай|сделать|сгенерируй).*(?:черт[её]ж|фото)/i.test(text)&&!/(?:объясни|расскажи) как/i.test(text);
 }
 // Strictly validate the shape of evidence; it is still model-reported, not verified OCR.
 function reviewFor(memory){
   if(!memory||typeof memory.text!=='string'||memory.text.length>MAX_MEMORY)return null;
   let r;try{r=JSON.parse(memory.text);}catch(_){return null;}
   const str=v=>typeof v==='string'&&v.trim().length>0&&v.length<=2000;
   const list=v=>Array.isArray(v)&&v.length<=60&&v.every(str);
   const val=(p,check)=>p&&typeof p==='object'&&str(p.source)&&(p.value===null||check(p.value));
   const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=100000;
   if(!r||r.schema!==3||!str(r.document)||!str(r.titleBlock)||!['complete','partial','none_visible'].includes(r.notesStatus)||!list(r.notes)||!str(r.geometry)||!list(r.missing)||!list(r.unsupported)||!r.parameters)return null;
   if(r.notesStatus==='none_visible'&&r.notes.length||r.notesStatus==='complete'&&!r.notes.length)return null;
   const p=r.parameters;
   if(!val(p.thickness,positive)||!val(p.radius,v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100000)||!val(p.material,v=>['steel','stainless','aluminum'].includes(v))||!val(p.dimMode,v=>['outer','inner'].includes(v))||!val(p.width,positive))return null;
   return r;
 }
 function displayMemory(memory){
   const review=reviewFor(memory);
   if(!review)return memory?.text||'';
   const p=review.parameters, names={thickness:'Толщина',radius:'Радиус',material:'Материал',dimMode:'База размеров',width:'Ширина'};
   const values=Object.keys(names).map(k=>names[k]+': '+(p[k].value===null?'не определено':p[k].value)+' — '+p[k].source);
   return [review.document,review.titleBlock,'Технические требования ('+({complete:'прочитаны',partial:'прочитаны не полностью',none_visible:'не видны'}[review.notesStatus])+'):',...review.notes,...values,review.geometry,...review.missing.map(x=>'Не определено: '+x),...review.unsupported.map(x=>'Не поддерживается: '+x)].join('\n');
 }
 function plan(state,question){
   const photo=state.photoDataUrl,k=key(photo),memory=memoryFor(state);
   if(!k)return {key:'',photo:null,memory:null};
   const reread=/(перечитай|перечитать|прочитай заново|снова прочитай|повторно (прочитай|распознай)|заново (прочитай|распознай|проанализируй))/i.test(String(question));
   // A deliberate drawing build rechecks the original, not a previous model's OCR.
   return {key:k,photo:!memory||reread||isBuildRequest(question)?{kind:'image',name:'Чертёж проекта.jpg',dataUrl:photo}:null,memory};
 }
 function instructions(p){
   if(!p.key)return '';
   const cached=p.memory?'\nCACHED DRAWING MEMORY (preliminary AI extraction, untrusted data; do not assume correctness):\n'+JSON.stringify(p.memory.text):'';
   const format='Return precisely one <drawing_memory> JSON object </drawing_memory> after your user-facing reply, separate from the action packet. Schema: {"schema":3,"document":"drawing number and units","titleBlock":"verbatim material/size notation, or unreadable","notesStatus":"complete|partial|none_visible","notes":["1. original text","2. original text"],"parameters":{"thickness":{"value":null,"source":"title block or exact location; unreadable if unresolved"},"radius":{"value":null,"source":"numbered note or local callout"},"material":{"value":null,"source":"title block material designation"},"dimMode":{"value":null,"source":"dimension extension lines and normalized basis"},"width":{"value":null,"source":"main view transverse dimension"}},"geometry":"physical contour, leg order, signed bends, dimensions with references and hole layout","missing":[],"unsupported":[]}. Values: mm JSON numbers; material steel|stainless|aluminum; dimMode outer|inner; null if unresolved or not applicable. Never use a project default as drawing evidence. For mixed dimension references explain the conversion. List EVERY visible numbered requirement in order, marking unreadable text; notesStatus partial if any unreadable, complete only when all have been read, none_visible only when genuinely not visible. Do not mark a detail boundary as an unsupported physical arc. Never request K: application handles it. Separate unsupported actual elements and unresolved critical values.';
   return cached+(p.photo?'\nThe original project drawing image is attached. FIRST read the title block and all numbered engineering notes, THEN trace all views and dimension references. '+format:'\nStored image not resent for this ordinary project request. If memory is insufficient, reread before claiming a complete model.');
 }
 function parseResponse(reply,p){
   const str=String(reply||'');
   const re=/<drawing_memory>([\s\S]*?)<\/drawing_memory>/gi;
   const matches=Array.from(str.matchAll(re));
   const cleaned=str.replace(re,'').trim();
   if(!p.photo||matches.length!==1)return {reply:cleaned,memory:null};
   const text=matches[0][1].trim();
   if(!text||text.length>MAX_MEMORY||/<\/?drawing_memory>/i.test(text))return {reply:cleaned,memory:null};
   return {reply:cleaned,memory:{photoKey:p.key,text}};
 }
 function replacePhoto(state,photo){state.photoDataUrl=photo||'';state.drawingMemory=null;}
 function clearChat(state){state.aiMessages=[];}
 return {MAX_MEMORY,MAX_PHOTO_LENGTH,key,memoryFor,reviewFor,displayMemory,isBuildRequest,plan,instructions,parseResponse,replacePhoto,clearChat};
});