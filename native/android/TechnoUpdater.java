package ru.tehnolog.ceh;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name="TechnoUpdater")
public class TechnoUpdater extends Plugin {
    private final AtomicBoolean busy = new AtomicBoolean(false);
    private static final long MAX_BYTES=150L*1024L*1024L;
    private static final String APK_TYPE="application/vnd.android.package-archive";
    private static final String DOWNLOAD_PREFIX="https://github.com/Ispavednik/tehnolog-cex/releases/download/";
    private static String hex(byte[] data) {
        StringBuilder b=new StringBuilder();
        for(byte v:data)b.append(String.format(Locale.ROOT,"%02x",v&255));
        return b.toString();
    }
    private static boolean hash(String s){return s!=null&&s.matches("[a-f0-9]{64}");}
    private int signatureFlags(){return Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;}
    private long code(PackageInfo p){return Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode;}
    private String fingerprint(PackageInfo p) throws Exception {
        Signature[] s;
        if(Build.VERSION.SDK_INT>=28){
            if(p.signingInfo==null||p.signingInfo.hasMultipleSigners())throw new IOException("Неподдерживаемая подпись");
            s=p.signingInfo.getApkContentsSigners();
        } else s=p.signatures;
        if(s==null||s.length!=1)throw new IOException("Не удалось определить сертификат");
        return hex(MessageDigest.getInstance("SHA-256").digest(s[0].toByteArray()));
    }
    @PluginMethod public void getInfo(PluginCall call) {
        try {
            PackageInfo p=getContext().getPackageManager().getPackageInfo(getContext().getPackageName(),signatureFlags());
            JSObject r=new JSObject();r.put("packageName",p.packageName);r.put("versionCode",code(p));r.put("versionName",p.versionName);r.put("certificateSha256",fingerprint(p));call.resolve(r);
        }catch(Exception e){call.reject("Не удалось определить версию приложения");}
    }
    @PluginMethod public void openInstallSettings(PluginCall call) {
        if(Build.VERSION.SDK_INT<26){call.resolve();return;}
        getActivity().runOnUiThread(()->{
            try {getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getContext().getPackageName())));call.resolve();}
            catch(Exception e){call.reject("Не удалось открыть настройки установки");}
        });
    }
    private boolean wifi(){
        ConnectivityManager cm=(ConnectivityManager)getContext().getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
        if(Build.VERSION.SDK_INT<23){android.net.NetworkInfo info=cm==null?null:cm.getActiveNetworkInfo();return info!=null&&info.isConnected()&&info.getType()==ConnectivityManager.TYPE_WIFI;}
        NetworkCapabilities n=cm==null?null:cm.getNetworkCapabilities(cm.getActiveNetwork());
        return n!=null&&n.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
    }
    private boolean trusted(URL u,boolean initial){
        if(!"https".equals(u.getProtocol())||u.getUserInfo()!=null||(u.getPort()!=-1&&u.getPort()!=443))return false;
        String h=u.getHost().toLowerCase(Locale.ROOT);
        if(initial)return h.equals("github.com")&&u.toString().startsWith(DOWNLOAD_PREFIX)&&
            u.toString().substring(DOWNLOAD_PREFIX.length()).matches("v[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}-[1-9][0-9]{0,9}(-test)?/app-release\\.apk");
        return h.equals("github.com")||h.equals("release-assets.githubusercontent.com")||h.equals("objects.githubusercontent.com");
    }
    private void progress(long received,long total){
        JSObject r=new JSObject();r.put("received",received);r.put("total",total);notifyListeners("updateProgress",r);
    }
    private void download(String url,File tmp,long size,String sha,boolean wifiOnly) throws Exception {
        URL next=new URL(url);MessageDigest digest=MessageDigest.getInstance("SHA-256");
        for(int redirect=0;redirect<=5;redirect++){
            if(!trusted(next,redirect==0))throw new IOException("Недоверенный адрес обновления");
            HttpsURLConnection c=(HttpsURLConnection)next.openConnection();
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(30000);
            try{
                int status=c.getResponseCode();
                if(status>=300&&status<400){
                    String location=c.getHeaderField("Location");if(location==null)throw new IOException("Некорректное перенаправление");
                    next=new URL(next,location);continue;
                }
                if(status!=200)throw new IOException("Ошибка загрузки: HTTP "+status);
                long total=0,last=0;
                try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(tmp)){
                    byte[] buf=new byte[32768];int n;
                    if(wifiOnly&&!wifi())throw new IOException("Для обновления требуется Wi-Fi");
                    while((n=in.read(buf))!=-1){
                        total+=n;if(total>size||total>MAX_BYTES)throw new IOException("Неверный размер APK");
                        if(wifiOnly&&!wifi())throw new IOException("Wi-Fi отключён");
                        out.write(buf,0,n);digest.update(buf,0,n);
                        if(total-last>=262144){progress(total,size);last=total;}
                    }
                    out.getFD().sync();
                }
                if(total!=size||!sha.equals(hex(digest.digest())))throw new IOException("Контрольная сумма APK не совпала");
                progress(total,size);return;
            }finally{c.disconnect();}
        }
        throw new IOException("Слишком много перенаправлений");
    }
    @PluginMethod public void downloadAndInstall(PluginCall call) {
        if(!busy.compareAndSet(false,true)){call.reject("Обновление уже загружается");return;}
        if(Build.VERSION.SDK_INT>=26&&!getContext().getPackageManager().canRequestPackageInstalls()){
            busy.set(false);JSObject r=new JSObject();r.put("status","permissionRequired");call.resolve(r);return;
        }
        new Thread(()->{
            File file=null; boolean handedOff=false;
            try {
                String url=call.getString("apkUrl"),sha=call.getString("sha256"),cert=call.getString("certificateSha256"),name=call.getString("versionName");
                Integer version=call.getInt("versionCode");Integer size=call.getInt("size");
                boolean wifiOnly=Boolean.TRUE.equals(call.getBoolean("wifiOnly",true));
                if(url==null||!hash(sha)||!hash(cert)||name==null||!name.matches("[0-9]{1,3}\\.[0-9]{1,3}\\.[0-9]{1,3}")||version==null||size==null||size<1||size>MAX_BYTES||
                    !(url.equals(DOWNLOAD_PREFIX+"v"+name+"-"+version+"/app-release.apk")||url.equals(DOWNLOAD_PREFIX+"v"+name+"-"+version+"-test/app-release.apk")))throw new IOException("Некорректные метаданные");
                PackageManager pm=getContext().getPackageManager();
                PackageInfo installed=pm.getPackageInfo(getContext().getPackageName(),signatureFlags());
                if(version<=code(installed))throw new IOException("Версия не новее установленной");
                if(!cert.equals(fingerprint(installed)))throw new IOException("Подпись выпуска отличается от установленного приложения");
                if(wifiOnly&&!wifi())throw new IOException("Для загрузки требуется Wi-Fi");
                File dir=new File(getContext().getCacheDir(),"updates");
                if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("Нет каталога обновлений");
                file=File.createTempFile("release-", ".apk",dir);download(url,file,size,sha,wifiOnly);
                PackageInfo archive=pm.getPackageArchiveInfo(file.getAbsolutePath(),signatureFlags());
                if(archive==null||!installed.packageName.equals(archive.packageName)||code(archive)!=version||!name.equals(archive.versionName)||!cert.equals(fingerprint(archive)))throw new IOException("APK не соответствует установленному приложению или релизу");
                Uri uri=FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".updates",file);
                Intent intent=new Intent(Intent.ACTION_VIEW);intent.setDataAndType(uri,APK_TYPE);intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_ACTIVITY_NEW_TASK);
                // Android performs the final cryptographic APK verification and user confirmation.
                getContext().startActivity(intent);handedOff=true;
                JSObject r=new JSObject();r.put("status","installerOpened");call.resolve(r);
            }catch(Exception e){call.reject(e instanceof IOException?e.getMessage():"Не удалось подготовить обновление");}
            finally{if(!handedOff&&file!=null)file.delete();busy.set(false);}
        },"techno-update").start();
    }
}
