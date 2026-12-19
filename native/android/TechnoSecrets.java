package ru.tehnolog.ceh;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** The vault key stays in AndroidKeyStore; only authenticated ciphertext is stored. */
@CapacitorPlugin(name="TechnoSecrets")
public class TechnoSecrets extends Plugin {
    private static final String ALIAS="ru.tehnolog.ceh.connections.v1";
    private static final byte[] AAD="ru.tehnolog.ceh:connections:v1".getBytes(StandardCharsets.UTF_8);
    private static final int MAX_BYTES=768*1024;
    private AtomicFile file(){return new AtomicFile(new File(getContext().getNoBackupFilesDir(),"connections-v1.enc"));}
    private SecretKey key(boolean create) throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        java.security.Key old=ks.getKey(ALIAS,null);
        if(old instanceof SecretKey)return (SecretKey)old;
        if(!create||old!=null)throw new IllegalStateException("Vault key unavailable");
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build());
        return generator.generateKey();
    }
    private static byte[] utf8(String s){return s.getBytes(StandardCharsets.UTF_8);}
    private static String b64(byte[] v){return Base64.encodeToString(v,Base64.NO_WRAP);}
    private static byte[] unb64(String v){return Base64.decode(v,Base64.NO_WRAP);}
    private String decrypt(AtomicFile f) throws Exception {
        byte[] packed=f.readFully();
        if(packed.length>MAX_BYTES*2)throw new IllegalStateException("Vault too large");
        JSONObject envelope=new JSONObject(new String(packed,StandardCharsets.UTF_8));
        if(envelope.getInt("version")!=1)throw new IllegalStateException("Vault version");
        byte[] iv=unb64(envelope.getString("iv")),ct=unb64(envelope.getString("ciphertext"));
        if(iv.length!=12||ct.length<16||ct.length>MAX_BYTES+16)throw new IllegalStateException("Vault envelope");
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,iv));cipher.updateAAD(AAD);
        String plain=new String(cipher.doFinal(ct),StandardCharsets.UTF_8);
        if(new JSONObject(plain).getInt("schema")!=1)throw new IllegalStateException("Vault schema");
        return plain;
    }
    @PluginMethod public synchronized void load(PluginCall call){
        try {
            AtomicFile f=file();
            // AtomicFile may have an interrupted-write backup even when base is absent.
            File base=f.getBaseFile();
            String payload=base.exists()||new File(base.getPath()+".bak").exists()?decrypt(f):"";
            JSObject result=new JSObject();result.put("payload",payload);call.resolve(result);
        } catch(Exception e){call.reject("Не удалось прочитать защищённые подключения");}
    }
    @PluginMethod public synchronized void save(PluginCall call){
        FileOutputStream out=null;AtomicFile f=file();
        try {
            String payload=call.getString("payload");
            if(payload==null||utf8(payload).length>MAX_BYTES||new JSONObject(payload).getInt("schema")!=1){call.reject("Некорректный формат подключений");return;}
            File base=f.getBaseFile();boolean exists=base.exists()||new File(base.getPath()+".bak").exists();
            // Do not overwrite existing unreadable ciphertext with a regenerated key.
            if(exists)decrypt(f);
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key(!exists));cipher.updateAAD(AAD);
            byte[] ct=cipher.doFinal(utf8(payload)),iv=cipher.getIV();
            if(iv==null||iv.length!=12)throw new IllegalStateException("Invalid IV");
            JSONObject env=new JSONObject();env.put("version",1);env.put("iv",b64(iv));env.put("ciphertext",b64(ct));
            out=f.startWrite();out.write(utf8(env.toString()));f.finishWrite(out);out=null;
            if(!payload.equals(decrypt(f)))throw new IllegalStateException("Vault verification failed");
            call.resolve();
        }catch(Exception e){if(out!=null)f.failWrite(out);call.reject("Не удалось сохранить защищённые подключения");}
    }
}
