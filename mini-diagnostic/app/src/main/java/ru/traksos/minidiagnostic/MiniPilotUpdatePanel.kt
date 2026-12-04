package ru.traksos.minidiagnostic

import android.Manifest
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun MiniPilotUpdatePanel(enabled:Boolean,settings:Boolean=false){
    if(!BuildConfig.MINI_PILOT_BUILD)return
    val context=LocalContext.current
    val prefs=remember(context){MiniPilotUpdate.prefs(context)}
    var revision by remember{mutableIntStateOf(0)}
    var release by remember{mutableStateOf<MiniPilotRelease?>(null)}
    var status by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var message by remember{mutableStateOf("")}
    val scope=rememberCoroutineScope()
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,_->revision++}
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(revision){
        val cached=withContext(Dispatchers.IO){MiniPilotUpdate.cached(context)}
        release=cached
        status=prefs.getString("status","").orEmpty()
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){
        MiniPilotUpdate.schedule(context);revision++
    }
    if(!settings&&release==null)return
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(if(release!=null)"Доступно обновление "+release!!.versionName else "Обновления приложения",style=MaterialTheme.typography.titleMedium)
            if(settings)Text("Установлено: "+BuildConfig.VERSION_NAME+" · "+BuildConfig.VERSION_CODE+(if(BuildConfig.MINI_FOUNDER_REQUIRED)" · закрытая версия" else " · без активации"))
            if(release!=null) {
                Text("Обновление поверх приложения, без удаления истории. Android запросит подтверждение.")
                Button(onClick={if(!MiniPilotUpdate.open(context,release!!))message="Не удалось открыть загрузку"},
                    enabled=enabled&&!busy,modifier=Modifier.fillMaxWidth()){Text("Скачать обновление")}
            }
            if(settings){
                if(!MiniPilotUpdate.enabled())Text("Адрес HTTPS сервера не настроен в этой сборке.")
                else{
                    OutlinedButton(onClick={
                        busy=true;message=""
                        scope.launch{try{
                            val ok=withContext(Dispatchers.IO){MiniPilotUpdate.check(context)}
                            message=if(ok)"Проверка завершена" else "Не удалось сохранить результат"
                            revision++
                        }catch(e:CancellationException){throw e}
                        catch(_:Exception){message="Сервер обновлений недоступен"}
                        finally{busy=false}}
                    },enabled=enabled&&!busy,modifier=Modifier.fillMaxWidth()){Text(if(busy)"Проверяем…" else "Проверить обновления")}
                    if(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                        TextButton(onClick={permission.launch(Manifest.permission.POST_NOTIFICATIONS)},enabled=enabled&&!busy){Text("Разрешить уведомления об обновлениях")}
                }
                if(busy)MiniLoadingLine()
                if(status=="SIGNER_MISMATCH")Text("Подпись новой сборки отличается. Не удаляйте приложение: требуется согласовать переход на постоянный сертификат.",color=MaterialTheme.colorScheme.error)
            }
            if(message.isNotEmpty())Text(message)
        }
    }
}
