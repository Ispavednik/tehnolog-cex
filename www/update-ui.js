(function(){
  'use strict';
  const U=window.TechnoUpdate,V=window.TechnoAppVersion;
  if(!U||!V)return;
  const el=id=>document.getElementById(id);
  const cap=window.Capacitor;
  const native=!!(cap&&cap.isNativePlatform&&cap.isNativePlatform());
  function bridge(name){try{return native&&(cap.registerPlugin?cap.registerPlugin(name):cap.Plugins[name]);}catch(_){return null;}}
  const updater=bridge('TechnoUpdater'),http=bridge('CapacitorHttp');
  let current=V,found=null,checking=false,downloading=false,permissionNeeded=false,token=0;
  let prefs={channel:'stable'},lastCheck=0;
  try {const saved=JSON.parse(localStorage.getItem('techno.update.prefs')||'{}');prefs={channel:saved.channel==='test'?'test':'stable'};}catch(_){}
  const setStatus=s=>{el('update-status').textContent=s;};
  function bounded(promise,ms,message){
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms);})]).finally(()=>clearTimeout(timer));
  }
  function savePrefs(){try{localStorage.setItem('techno.update.prefs',JSON.stringify(prefs));}catch(_){}}
  function showFound(m){
    found=m;permissionNeeded=false;el('update-indicator').hidden=!m;el('update-ready-btn').hidden=!m;el('update-details').hidden=!m;
    el('update-install').hidden=!m;el('update-install').disabled=false;
    el('update-permission').hidden=true;el('update-progress').hidden=true;
    if(!m)return;
    el('update-ready-btn').textContent='↑ Доступно обновление '+m.versionName;
    el('update-new-version').textContent=m.versionName+(m.channel==='test'?' · тест':'');
    el('update-size').textContent=(m.size/1048576).toFixed(1)+' МБ';
    el('update-notes').textContent=m.notes||'Изменения не указаны.';
    el('update-release-link').href=m.releaseUrl;
    if(updater&&current.certificateSha256&&current.certificateSha256!==m.certificateSha256){
      el('update-install').disabled=true;
      setStatus('Подпись версии отличается. Не удаляйте приложение без резервной копии; установка поверх текущей версии недоступна.');
    }else if(!updater||!current.certificateSha256){
      el('update-install').hidden=true;setStatus('В этой сборке доступен просмотр релиза. Встроенная установка требует Android-модуль.');
    }
  }
  async function getJson(url){
    if(http){
      const r=await bounded(http.get({url,headers:{Accept:'application/json','Cache-Control':'no-cache'},connectTimeout:10000,readTimeout:15000}),30000,'GitHub не ответил вовремя');
      if(r.status<200||r.status>=300)throw Error('HTTP '+r.status);
      return typeof r.data==='string'?JSON.parse(r.data):r.data;
    }
    const c=new AbortController(),timer=setTimeout(()=>c.abort(),15000);
    try{const r=await fetch(url,{signal:c.signal,credentials:'omit',headers:{Accept:'application/json','Cache-Control':'no-cache'}});if(!r.ok)throw Error('HTTP '+r.status);return await r.json();}
    finally{clearTimeout(timer);}
  }
  async function check(quiet){
    if(checking||downloading)return;
    const my=++token;checking=true;lastCheck=Date.now();el('update-check').disabled=true;el('update-install').disabled=true;
    setStatus('Проверка обновлений…');
    try {
      if(updater)current=await bounded(updater.getInfo(),8000,'Android не ответил на запрос версии');
      if(!U.validCode(current.versionCode))throw Error('Неизвестная версия');
      el('update-current-version').textContent=current.versionName+' · '+current.versionCode;
      const result=await U.checkDetails({current:current.versionCode,channel:prefs.channel,getJson});
      const m=result.manifest;
      if(my!==token)return;
      setStatus(({available:'Доступно обновление', 'up-to-date':'Новой версии для установки пока не опубликовано.', 'test-only':'Есть тестовая версия. Чтобы увидеть её, выберите тестовый канал.', incomplete:'Новый релиз найден, но APK или метаданные обновления ещё не опубликованы.'})[result.status]);
      showFound(m);
    }catch(e){if(my===token){showFound(null);setStatus('Не удалось проверить обновления: '+(e&&e.message?e.message:'ошибка связи')+'. Повторите проверку.');}}
    finally{checking=false;el('update-check').disabled=false;}
  }
  async function install(){
    if(!found||checking||downloading||!updater||!current.certificateSha256||current.certificateSha256!==found.certificateSha256)return;
    downloading=true;el('update-install').disabled=true;el('update-progress').hidden=false;el('update-progress').value=0;
    setStatus('Загрузка и проверка APK…');
    let listener,finished=false;
    try{
      // Progress is optional: a broken event subscription must not block installation.
      Promise.resolve().then(()=>updater.addListener('updateProgress',e=>{if(!finished&&e.total>0)el('update-progress').value=Math.min(100,Math.floor(e.received*100/e.total));})).then(l=>{
        if(finished){if(l)Promise.resolve(l.remove()).catch(()=>{});}else listener=l;
      }).catch(()=>{});
      const r=await updater.downloadAndInstall({...found,wifiOnly:false});
      if(r.status==='permissionRequired'){
        permissionNeeded=true;el('update-permission').hidden=false;el('update-progress').hidden=true;
        setStatus('Android требует разрешение на установку из этого приложения. Откройте настройки, затем вернитесь и нажмите «Обновить».');
      }else if(r.status==='installerOpened'){setStatus('Открыт системный установщик. Подтвердите обновление в Android.');el('update-progress').value=100;}
      else throw Error('Неизвестный ответ установщика');
    }catch(e){setStatus((e&&e.message)||'Обновление не подготовлено');el('update-progress').hidden=true;}
    finally{finished=true;downloading=false;el('update-install').disabled=false;if(listener)Promise.resolve().then(()=>listener.remove()).catch(()=>{});}
  }
  el('update-channel').value=prefs.channel;savePrefs();
  el('update-current-version').textContent=current.versionName+' · '+current.versionCode;
  function openUpdates(){el('main-menu').open=false;el('update-modal').hidden=false;if(!downloading&&!permissionNeeded)check(false);}
  el('update-menu-btn').addEventListener('click',openUpdates);
  el('update-ready-btn').addEventListener('click',openUpdates);
  el('update-close').addEventListener('click',()=>{el('update-modal').hidden=true;});
  el('update-check').addEventListener('click',()=>check(false));
  el('update-install').addEventListener('click',install);
  el('update-permission').addEventListener('click',()=>{if(permissionNeeded&&updater)updater.openInstallSettings().catch(()=>setStatus('Откройте настройки Android вручную.'));});
  el('update-channel').addEventListener('change',e=>{if(downloading||checking){e.target.value=prefs.channel;return;}prefs.channel=e.target.value;savePrefs();showFound(null);check(false);});
  // Check metadata only. APK downloading always requires an explicit click.
  setTimeout(()=>check(true),1500);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!permissionNeeded&&Date.now()-lastCheck>300000)check(true);});
})();

