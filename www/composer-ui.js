(function(root){
 'use strict';
 root.bindTechnoComposer=function(options){
  const C=root.TechnoComposer,el=id=>document.getElementById(id),input=el('ai-input');
  let files=[],busy=false,reading=false,voice=null,listener=null,seq=0,generation=0;
  function changeDraft(text){input.value=text;options.onDraft(text);}
  const cap=root.Capacitor,native=!!(cap&&cap.isNativePlatform&&cap.isNativePlatform());
  let plugin=null;try{if(native)plugin=cap.registerPlugin?cap.registerPlugin('TechnoSpeech'):cap.Plugins.TechnoSpeech;}catch(_){}
  const status=msg=>el('ai-compose-status').textContent=msg||'';
  function refresh(){
    el('ai-photo-attach').disabled=busy||reading||!!voice;
    el('ai-mic-btn').hidden=!!voice;
    el('ai-mic-btn').disabled=busy||reading||!plugin;
    el('ai-voice-stop').hidden=!voice;
    if(voice)el('ai-voice-stop').disabled=voice.phase!=='listening';
    el('ai-send-btn').disabled=busy||reading||!!(voice&&voice.phase!=='listening');
    input.readOnly=busy||!!voice;
    el('ai-vision-confirm-wrap').hidden=!files.some(f=>f.kind==='image');
    const list=el('ai-attachments');list.replaceChildren();list.hidden=files.length===0;
    files.forEach(f=>{
      const item=document.createElement('div');item.className='ai-attachment';
      if(f.kind==='image'){const img=document.createElement('img');img.src=f.dataUrl;img.alt='Фото';item.append(img);}
      const desc=document.createElement('button');desc.type='button';desc.className='ai-attachment-name';desc.textContent=f.name;desc.title='Просмотр '+f.name;desc.addEventListener('click',()=>preview(f));item.append(desc);
      const remove=document.createElement('button');remove.type='button';remove.className='btn';remove.textContent='✕';remove.setAttribute('aria-label','Удалить '+f.name);remove.disabled=busy||reading||!!voice;
      remove.addEventListener('click',()=>{files=files.filter(x=>x!==f);refresh();});item.append(remove);list.append(item);
    });
  }
  function preview(f){el('ai-preview-name').textContent=f.name;el('ai-preview-image').hidden=f.kind!=='image';el('ai-preview-text').hidden=f.kind!=='text';if(f.kind==='image')el('ai-preview-image').src=f.dataUrl;else el('ai-preview-text').textContent=f.text;el('ai-attachment-preview').hidden=false;}
  function closePreview(){el('ai-attachment-preview').hidden=true;el('ai-preview-image').removeAttribute('src');el('ai-preview-text').textContent='';}
  el('ai-preview-close').addEventListener('click',closePreview);
  const nameOf=f=>String(f.name||'Вложение').slice(0,180);
  async function imageFrom(file){
    const url=URL.createObjectURL(file);
    try{
      const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('Не удалось открыть изображение'));img.src=url;});
      if(!img.width||!img.height||img.width*img.height>48000000)throw Error('Слишком большое изображение');
      const scale=Math.min(1,1400/Math.max(img.width,img.height)),c=document.createElement('canvas');
      c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));
      const ctx=c.getContext('2d');if(!ctx)throw Error('Не удалось обработать фото');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
      return {name:nameOf(file),kind:'image',dataUrl:c.toDataURL('image/jpeg',0.8)};
    }finally{URL.revokeObjectURL(url);}
  }
  async function addFiles(selected){
    if(busy||reading||voice)return;
    reading=true;const gen=generation;refresh();
    try{
      for(const file of selected){
        if(gen!==generation)break;
        try{
          if(files.length>=C.MAX_COUNT)throw Error('Можно прикрепить до 4 файлов');
          const kind=C.classify(file.name,file.type,file.size);
          let item;
          if(kind==='image')item=await imageFrom(file);
          else{
            if(file.size>192000)throw Error('Текстовый файл превышает лимит');
            const t=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
            item={name:nameOf(file),kind:'text',text:t};
          }
          if(gen!==generation)break;C.check([...files,item]);files.push(item);if(kind==='image')el('ai-vision-confirm').checked=false;
        }catch(e){status(nameOf(file)+': '+(e.message||'Не удалось открыть файл'));}
      }
    }finally{reading=false;refresh();}
  }
  async function send(){
    if(busy||reading||voice)return;
    const raw=input.value,attached=files.slice();
    const text=raw.trim()||(attached.length?'Проанализируй приложенные материалы.':'');
    if(!text)return;
    if(attached.some(a=>a.kind==='image')&&!el('ai-vision-confirm').checked){status('Подтвердите, что выбранная модель поддерживает распознавание изображений');return;}
    busy=true;status('');refresh();
    const gen=generation;let accepted=false;
    const accept=()=>{if(gen!==generation||accepted)return;accepted=true;if(input.value===raw)changeDraft('');};
    const restore=()=>{if(gen===generation&&accepted&&!input.value)changeDraft(raw);};
    try{
      const ok=await options.send(text,attached,accept);
      if(gen===generation){
        if(ok){accept();files=files.filter(f=>!attached.includes(f));}
        else restore();
      }
    }catch(e){if(gen===generation){restore();status('Не удалось отправить: '+(e.message||'ошибка'));}}
    finally{busy=false;refresh();}
  }
  function dispatch(e){
    const result=C.voiceReducer(voice,e);voice=result.state;
    if(result.draft!==undefined)changeDraft(result.draft);
    if(result.error)status(result.error+' · черновик сохранён');
    else if(e.type==='final'&&!result.send)status('Черновик готов');
    refresh();
    if(result.send)void send();
    return result;
  }
  async function startVoice(){
    if(voice||busy||reading||!plugin)return;
    const id=Date.now().toString(36)+'-'+(++seq);
    dispatch({type:'start',id,base:input.value});status('Запуск микрофона…');
    try{
      if(!listener)listener=await plugin.addListener('speechEvent',e=>{
        if(!voice||voice.id!==e.sessionId)return;
        dispatch({id:e.sessionId,type:e.type,text:e.text,error:e.error});
      });
      await plugin.start({sessionId:id});
      if(voice&&voice.id===id){dispatch({type:'ready',id});status('Запись…');}else await plugin.cancel({sessionId:id});
    }catch(e){if(voice&&voice.id===id)dispatch({type:'error',id,error:e.message||'Микрофон недоступен'});}
  }
  async function stopVoice(mode){
    if(!voice)return;
    const id=voice.id,r=dispatch({type:'stop',id,mode});if(!r.stop)return;
    status('Распознавание…');
    try{await plugin.stop({sessionId:id});}catch(e){if(voice&&voice.id===id)dispatch({type:'error',id,error:e.message||'Запись прервана'});}
  }
  el('ai-mic-btn').addEventListener('click',startVoice);
  el('ai-voice-stop').addEventListener('click',()=>stopVoice('keep'));
  el('ai-send-btn').addEventListener('click',()=>voice?stopVoice('send'):send());
  input.addEventListener('input',()=>options.onDraft(input.value));
  input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(!voice)void send();}});
  el('ai-photo-attach').addEventListener('click',()=>{const p=el('ai-attach-options');p.hidden=!p.hidden;});
  el('ai-attach-gallery').addEventListener('click',()=>el('ai-gallery-input').click());
  el('ai-attach-camera').addEventListener('click',()=>el('ai-camera-input').click());
  el('ai-attach-files').addEventListener('click',()=>el('ai-files-input').click());
  el('ai-attach-text').addEventListener('click',()=>{if(!busy&&!voice){input.focus();status('Вставьте текст в командную строку');el('ai-attach-options').hidden=true;}});
  for(const id of ['ai-gallery-input','ai-camera-input','ai-files-input'])el(id).addEventListener('change',e=>{const chosen=Array.from(e.target.files||[]);e.target.value='';el('ai-attach-options').hidden=true;void addFiles(chosen);});
  el('ai-model').addEventListener('input',()=>{el('ai-vision-confirm').checked=false;});
  if(!plugin)el('ai-mic-btn').title='Голосовой ввод доступен в Android-сборке';
  refresh();
  const api={async runPrompt(text){if(voice||busy||reading)return false;busy=true;status('');refresh();try{return await options.send(text,[]);}catch(e){status('Не удалось отправить: '+(e.message||'ошибка'));return false;}finally{busy=false;refresh();}},stagePrompt(text){if(!voice&&!busy){changeDraft(text);input.focus();}},cancelVoice(){if(voice){const id=voice.id;dispatch({type:'error',id,error:'Запись остановлена'});if(plugin)void plugin.cancel({sessionId:id}).catch(()=>{});}},resetProject(draft){api.cancelVoice();closePreview();generation++;files=[];changeDraft(typeof draft==='string'?draft:'');el('ai-vision-confirm').checked=false;el('ai-attach-options').hidden=true;status('');refresh();}};
  return api;
 };
})(window);
