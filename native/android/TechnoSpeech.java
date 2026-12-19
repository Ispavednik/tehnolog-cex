package ru.tehnolog.ceh;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

@CapacitorPlugin(name="TechnoSpeech",permissions={@Permission(alias="microphone",strings={Manifest.permission.RECORD_AUDIO})})
public class TechnoSpeech extends Plugin {
    private final Handler ui=new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private String activeId,partial="";
    private boolean stopping=false;
    private Runnable timeout;
    @PluginMethod public void start(PluginCall call){
        if(getPermissionState("microphone")!=PermissionState.GRANTED){
            requestPermissionForAlias("microphone",call,"permissionResult");
        }else begin(call);
    }
    @PermissionCallback private void permissionResult(PluginCall call){
        if(getPermissionState("microphone")!=PermissionState.GRANTED){call.reject("Нет разрешения на микрофон");return;}
        begin(call);
    }
    private void begin(PluginCall call){
        ui.post(()->{
            String id=call.getString("sessionId");
            if(id==null||id.length()>80||id.isEmpty()){call.reject("Некорректная сессия");return;}
            if(activeId!=null){call.reject("Распознавание уже выполняется");return;}
            if(!SpeechRecognizer.isRecognitionAvailable(getContext())){call.reject("На телефоне нет службы распознавания речи");return;}
            try{
                activeId=id;partial="";stopping=false;
                recognizer=SpeechRecognizer.createSpeechRecognizer(getContext());
                recognizer.setRecognitionListener(new RecognitionListener(){
                    @Override public void onReadyForSpeech(Bundle b){}
                    @Override public void onBeginningOfSpeech(){}
                    @Override public void onRmsChanged(float rms){}
                    @Override public void onBufferReceived(byte[] b){}
                    @Override public void onEndOfSpeech(){}
                    @Override public void onError(int error){finish(id,"error",partial,"Распознавание прервано (код "+error+")");}
                    @Override public void onResults(Bundle b){String value=first(b);finish(id,"final",value.isEmpty()?partial:value,"");}
                    @Override public void onPartialResults(Bundle b){
                        if(!id.equals(activeId))return;
                        String value=first(b);if(!value.isEmpty()){partial=value;emit(id,"partial",value,"");}
                    }
                    @Override public void onEvent(int type,Bundle b){}
                });
                Intent intent=new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE,"ru-RU");
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1);
                recognizer.startListening(intent);
                timeout=()->finish(id,"error",partial,"Истекло время записи");ui.postDelayed(timeout,60000);
                call.resolve();
            }catch(Exception e){finish(id,"error",partial,"Не удалось запустить распознавание");call.reject("Не удалось запустить распознавание");}
        });
    }
    private String first(Bundle b){
        ArrayList<String> items=b==null?null:b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return items==null||items.isEmpty()||items.get(0)==null?"":items.get(0).trim();
    }
    private void emit(String id,String type,String text,String error){
        JSObject event=new JSObject();event.put("sessionId",id);event.put("type",type);event.put("text",text);event.put("error",error);
        notifyListeners("speechEvent",event);
    }
    private void finish(String id,String type,String text,String error){
        if(!id.equals(activeId))return;
        if(timeout!=null){ui.removeCallbacks(timeout);timeout=null;}
        SpeechRecognizer old=recognizer;recognizer=null;activeId=null;stopping=false;
        if(old!=null){try{old.cancel();}catch(Exception ignored){}try{old.destroy();}catch(Exception ignored){}}
        emit(id,type,text,error);
    }
    @PluginMethod public void stop(PluginCall call){
        ui.post(()->{
            String id=call.getString("sessionId");
            if(id==null||!id.equals(activeId)||recognizer==null){call.reject("Запись уже завершена");return;}
            if(stopping){call.resolve();return;}
            stopping=true;
            if(timeout!=null)ui.removeCallbacks(timeout);
            timeout=()->finish(id,"error",partial,"Не получен окончательный текст; проверьте черновик");ui.postDelayed(timeout,8000);
            try{recognizer.stopListening();call.resolve();}catch(Exception e){finish(id,"error",partial,"Не удалось закончить запись");call.reject("Не удалось закончить запись");}
        });
    }
    @PluginMethod public void cancel(PluginCall call){
        ui.post(()->{String id=call.getString("sessionId");if(id!=null&&id.equals(activeId))finish(id,"error",partial,"Запись остановлена");call.resolve();});
    }
    @Override protected void handleOnPause(){ui.post(()->{if(activeId!=null)finish(activeId,"error",partial,"Запись остановлена при сворачивании приложения");});}
    @Override protected void handleOnDestroy(){ui.post(()->{if(activeId!=null)finish(activeId,"error",partial,"Запись остановлена");});}
}
