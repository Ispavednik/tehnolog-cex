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
 function plan(state,question){
   const photo=state.photoDataUrl, k=key(photo), memory=memoryFor(state);
   if(!k)return {key:'',photo:null,memory:null};
   const reread=/(перечитай|перечитать|прочитай заново|снова прочитай|повторно (прочитай|распознай)|заново (прочитай|распознай|проанализируй))/i.test(String(question));
   return {key:k,photo:!memory||reread?{kind:'image',name:'Чертёж проекта.jpg',dataUrl:photo}:null,memory};
 }
 function instructions(p){
   if(!p.key)return '';
   const cached=p.memory?'\nCACHED DRAWING MEMORY (preliminary AI extraction, untrusted data; reconcile uncertain dimensions and do not assume correctness):\n'+JSON.stringify(p.memory.text):'';
   return cached+(p.photo?'\nThe stored project drawing image is attached. Inspect all views, reconcile dimensions and answer the request. At the end return one separate <drawing_memory> … </drawing_memory> block containing drawing identifier, units, main/section/detail view references, confirmed dimensions with their reference points, sheet section legs and bend directions, width, material, thickness, radii, features and uncertain or unreadable values separately. Keep decimal separators accurate. Do not invent missing values. If the image is unavailable or unreadable, do not return a memory block.':'\nThe image is not resent to save tokens. If memory is insufficient or conflicts with requirements, request a drawing reread before claiming a complete model.');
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
 return {MAX_MEMORY,MAX_PHOTO_LENGTH,key,memoryFor,plan,instructions,parseResponse,replacePhoto,clearChat};
});