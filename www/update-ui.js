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
  let prefs={auto:true,wifi:true,channel:'stable'};
  try {const saved=JSON.parse(localStorage.getItem('techno.update.prefs')||'{}');prefs={auto:saved.auto!==false,wifi:saved.wifi!==false,channel:saved.channel==='test'?'test':'stable'};}catch(_){}
  const setStatus=s=>{el('update-status').textContent=s;};
  function savePrefs(){try{localStorage.setItem('techno.update.prefs',JSON.stringify(prefs));}catch(_){}}
  function showFound(m){
    found=m;permissionNeeded=false;el('update-indicator').hidden=!m;el('update-details').hidden=!m;
    el('update-install').hidden=!m;el('update-install').disabled=false;
    el('update-permission').hidden=true;el('update-progress').hidden=true;
    if(!m)return;
    el('update-new-version').textContent=m.versionName+(m.channel==='test'?' · тест':'');
    el('update-size').textContent=(m.size/1048576).toFixed(1)+' МБ';
    el('update-notes').textContent=m.notes||'Изменения не указаны.';
    el('update-release-link').href=m.releaseUrl;
    if(updater&&current.certificateSha256&&current.certificateSha256!==m.certificateSha256){
      el('update-install').disabled=true;
      setStatus('Подпись версии отличается. Не удаляйте приложение без резервной копии; автоматическое обновление недоступно.');
    }else if(!updater||!current.certificateSha256){
      el('update-install').hidden=true;setStatus('В этой сборке доступен просмотр релиза. Встроенная установка требует Android-модуль.');
    }
  }
  async function getJson(url){
    if(http){
      const r=await http.get({url,headers:{Accept:'application/json'},connectTimeout:10000,readTimeout:15000});
      if(r.status<200||r.status>=300)throw Error('HTTP '+r.status);
      return typeof r.data==='string'?JSON.parse(r.data):r.data;
    }
    const c=new AbortController(),timer=setTimeout(()=>c.abort(),15000);
    try{const r=await fetch(url,{signal:c.signal,credentials:'omit',headers:{Accept:'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);return await r.json();}
    finally{clearTimeout(timer);}
  }
  async function check(quiet){
    if(checking||downloading)return;
    const my=++token;checking=true;el('update-check').disabled=true;
    if(!quiet)setStatus('Проверка…');
    try {
      if(updater){try{current=await updater.getInfo();}catch(_){current=V;}}
      if(!U.validCode(current.versionCode))throw Error('Неизвестная версия');
      el('update-current-version').textContent=current.versionName+' · '+current.versionCode;
      const m=await U.check({current:current.versionCode,channel:prefs.channel,getJson});
      if(my!==token)return;
      setStatus(m?'Доступно обновление':'Новой опубликованной версии нет.');
      showFound(m);
    }catch(e){if(my===token){showFound(null);setStatus('Не удалось проверить обновления. Проверьте интернет и попробуйте ещё раз.');}}
    finally{checking=false;el('update-check').disabled=false;}
  }
  async function install(){
    if(!found||downloading||!updater||!current.certificateSha256||current.certificateSha256!==found.certificateSha256)return;
    downloading=true;el('update-install').disabled=true;el('update-progress').hidden=false;el('update-progress').value=0;
    setStatus('Загрузка и проверка APK…');
    let listener;
    try{
      listener=await updater.addListener('updateProgress',e=>{if(e.total>0)el('update-progress').value=Math.min(100,Math.floor(e.received*100/e.total));});
      const r=await updater.downloadAndInstall({...found,wifiOnly:prefs.wifi});
      if(r.status==='permissionRequired'){
        permissionNeeded=true;el('update-permission').hidden=false;el('update-progress').hidden=true;
        setStatus('Android требует разрешение на установку из этого приложения. Откройте настройки, затем вернитесь и нажмите «Установить».');
      }else if(r.status==='installerOpened'){setStatus('Открыт системный установщик. Подтвердите обновление в Android.');el('update-progress').value=100;}
      else throw Error('Неизвестный ответ установщика');
    }catch(e){setStatus((e&&e.message)||'Обновление не подготовлено');el('update-progress').hidden=true;}
    finally{if(listener)try{await listener.remove();}catch(_){}downloading=false;el('update-install').disabled=false;}
  }
  el('update-auto').checked=prefs.auto;el('update-wifi').checked=prefs.wifi;el('update-channel').value=prefs.channel;
  el('update-current-version').textContent=current.versionName+' · '+current.versionCode;
  el('update-menu-btn').addEventListener('click',()=>{el('main-menu').open=false;el('update-modal').hidden=false;});
  el('update-close').addEventListener('click',()=>{el('update-modal').hidden=true;});
  el('update-check').addEventListener('click',()=>check(false));
  el('update-install').addEventListener('click',install);
  el('update-permission').addEventListener('click',()=>{if(permissionNeeded&&updater)updater.openInstallSettings().catch(()=>setStatus('Откройте настройки Android вручную.'));});
  el('update-auto').addEventListener('change',e=>{prefs.auto=e.target.checked;savePrefs();});
  el('update-wifi').addEventListener('change',e=>{prefs.wifi=e.target.checked;savePrefs();});
  el('update-channel').addEventListener('change',e=>{if(downloading||checking){e.target.value=prefs.channel;return;}prefs.channel=e.target.value;savePrefs();showFound(null);check(false);});
  if(prefs.auto)setTimeout(()=>check(true),1500);
})();
