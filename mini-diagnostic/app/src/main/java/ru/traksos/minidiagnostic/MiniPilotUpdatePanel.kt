package ru.traksos.minidiagnostic

import android.Manifest
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import java.util.Locale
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

internal fun miniPilotCheckDuration(elapsedMs:Long):String =
    if(elapsedMs < 1000L) "Проверка версии: меньше секунды."
    else "Проверка версии: "+(elapsedMs / 1000L)+" с."

internal fun miniPilotDownloadSize(bytes:Long):String =
    if(bytes < 1_000_000L) "меньше 1 МБ"
    else String.format(Locale.forLanguageTag("ru"),"%.1f МБ",bytes / 1_000_000.0)

// A completed network check is not the same as an available compatible APK.
internal fun miniUpdateStatusText(status:String,hasRelease:Boolean):String=when{
    status=="SIGNER_MISMATCH" -> "Новая версия несовместима с подписью установленного приложения. Не удаляйте приложение."
    hasRelease -> "Доступно совместимое обновление."
    status=="CURRENT" -> "Новых версий нет."
    status=="AVAILABLE" -> "Не удалось подтвердить совместимость сохранённого обновления. Проверьте ещё раз."
    else -> "Проверка обновлений ещё не выполнена."
}

@Composable
internal fun MiniPilotUpdatePanel(enabled:Boolean,settings:Boolean=false){
    if(!BuildConfig.MINI_PILOT_BUILD)return
    val context=LocalContext.current
    val prefs=remember(context){MiniPilotUpdate.prefs(context)}
    var revision by remember{mutableIntStateOf(0)}
    var release by remember{mutableStateOf<MiniPilotRelease?>(null)}
    var status by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var lastCheckMs by remember{mutableStateOf<Long?>(null)}
    var message by remember{mutableStateOf("")}
    val scope=rememberCoroutineScope()
    DisposableEffect(prefs){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,_->revision++}
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{prefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(revision){
        val snapshot=withContext(Dispatchers.IO){MiniPilotUpdate.cached(context) to prefs.getString("status","").orEmpty()}
        release=snapshot.first
        status=snapshot.second
    }
    val permission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){
        MiniPilotUpdate.schedule(context);revision++
    }
    if(!settings&&release==null)return
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(if(release!=null)"Доступно обновление "+release!!.versionName else "Обновления приложения",style=MaterialTheme.typography.titleMedium)
            if(settings){
                Text("Установленная версия: "+BuildConfig.VERSION_NAME)
                Text("Сборка "+BuildConfig.VERSION_CODE+(if(BuildConfig.MINI_FOUNDER_REQUIRED)" · закрытая версия" else " · без активации"),
                    style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if(release!=null) {
                Text("Скачивание в браузере: "+miniPilotDownloadSize(release!!.size)+". Ход загрузки виден в браузере.")
                Text("После скачивания откройте файл и подтвердите установку в Android. Текущую версию не удаляйте.")
                Button(onClick={
                    val candidate=release
                    if(candidate==null||!MiniPilotUpdate.open(context,candidate))message="Не удалось открыть загрузку. Проверьте обновления ещё раз."
                },enabled=enabled&&!busy,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("Скачать обновление")}
            }
            if(settings){
                if(!MiniPilotUpdate.enabled())Text("Обновления недоступны в этой сборке.")
                else{
                    if(!busy)Text((if(message.isNotEmpty())"Последний сохранённый результат: " else "")+miniUpdateStatusText(status,release!=null),
                        style=MaterialTheme.typography.bodyMedium,
                        color=if(status=="SIGNER_MISMATCH")MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
                    OutlinedButton(onClick={
                        busy=true;message="";lastCheckMs=null
                        val startedAt=SystemClock.elapsedRealtime()
                        scope.launch{try{
                            val checked=withContext(Dispatchers.IO){
                                val ok=MiniPilotUpdate.check(context)
                                Triple(ok,MiniPilotUpdate.cached(context),prefs.getString("status","").orEmpty())
                            }
                            if(checked.first){
                                release=checked.second;status=checked.third
                                message=""
                            }else message="Не удалось сохранить результат. Повторите проверку."
                            revision++
                        }catch(e:CancellationException){throw e}
                        catch(_:Exception){message="Не удалось связаться с сервером. Состояние новой версии не проверено."}
                        finally{lastCheckMs=SystemClock.elapsedRealtime()-startedAt;busy=false}}
                    },enabled=enabled&&!busy,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(busy)"Проверяем…" else "Проверить обновления")}
                    if(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                        TextButton(onClick={permission.launch(Manifest.permission.POST_NOTIFICATIONS)},enabled=enabled&&!busy){Text("Разрешить уведомления об обновлениях")}
                }
                if(busy)MiniLoadingLine()
                lastCheckMs?.let{Text(miniPilotCheckDuration(it),style=MaterialTheme.typography.bodySmall)}
                if(status=="SIGNER_MISMATCH")Text("Обратитесь к администратору для перехода на совместимую сборку.",style=MaterialTheme.typography.bodySmall)
            }
            if(message.isNotEmpty())Text(message)
        }
    }
}
