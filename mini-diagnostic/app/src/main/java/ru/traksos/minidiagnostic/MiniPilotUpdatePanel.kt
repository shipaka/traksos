package ru.traksos.minidiagnostic

import android.Manifest
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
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
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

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
    var downloadJob by remember{mutableStateOf<Job?>(null)}
    var downloaded by remember{mutableStateOf<MiniVerifiedPilotApk?>(null)}
    var downloadBytes by remember{mutableLongStateOf(0L)}
    var downloadSize by remember{mutableLongStateOf(0L)}
    var downloading by remember{mutableStateOf(false)}
    var saving by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    val saveApk=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/vnd.android.package-archive")){uri->
        val ready=downloaded
        if(uri!=null&&ready!=null&&!saving){
            saving=true;message=""
            scope.launch{try{
                val ok=withContext(Dispatchers.IO){
                    // Recheck the bytes as they are exported, not merely the cached filename.
                    val job=currentCoroutineContext()
                    context.contentResolver.openOutputStream(uri,"wt")?.use{out->
                        ready.file.inputStream().use{input->
                            MiniPilotApkVerifier.copyVerified(input,out,ready.release.size,ready.release.sha256,{job.ensureActive()})
                        }
                        true
                    }?:false
                }
                if(ok){
                    ready.file.delete();downloaded=null
                    message="Проверенный APK сохранён. Откройте его в приложении «Файлы» и подтвердите обновление Android. Старую версию не удаляйте."
                }else message="Не удалось сохранить файл. Повторите сохранение."
            }catch(e:CancellationException){throw e}
            catch(_:Exception){message="Сохранение не завершено. Не устанавливайте неполный файл; удалите его и повторите."}
            finally{saving=false}}
        }
    }
    // A verified cache file belongs to this panel; navigation must not accumulate APKs.
    DisposableEffect(downloaded){
        val prior=downloaded
        onDispose{prior?.file?.delete()}
    }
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
    if(!settings&&release==null&&downloaded==null&&!downloading&&!saving&&message.isBlank())return
    val working=busy||downloading||saving
    OutlinedCard(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(if(release!=null)"Доступно обновление "+release!!.versionName else "Обновления приложения",style=MaterialTheme.typography.titleMedium)
            if(settings){
                Text("Установленная версия: "+BuildConfig.VERSION_NAME)
                Text("Сборка "+BuildConfig.VERSION_CODE+(if(BuildConfig.MINI_FOUNDER_REQUIRED)" · закрытая версия" else " · без активации"),
                    style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if(release!=null) {
                Text("Размер APK: "+miniPilotDownloadSize(release!!.size)+". Перед сохранением проверим SHA-256, версию и подпись.")
                Button(onClick={
                    val candidate=release?:return@Button
                    downloaded=null;downloading=true;message="";downloadBytes=0;downloadSize=candidate.size
                    downloadJob=scope.launch{try{
                        val result=MiniPilotUpdate.downloadVerified(context,candidate){n->downloadBytes=n}
                        downloaded=result
                        message="APK проверен: размер, контрольная сумма, пакет, версия и подпись совпадают."
                    }catch(e:CancellationException){message="Загрузка отменена.";throw e}
                    catch(_:Exception){message="APK не загружен или не прошёл проверку. Непроверенный файл не сохранён."}
                    finally{downloading=false;downloadJob=null}}
                },enabled=enabled&&!working,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text("Скачать и проверить обновление")}
            }
            if(downloading){
                val fraction=if(downloadSize>0)(downloadBytes.toFloat()/downloadSize).coerceIn(0f,1f) else 0f
                LinearProgressIndicator(progress={fraction},modifier=Modifier.fillMaxWidth())
                Text(if(fraction>=1f)"Проверяем APK…" else "Загрузка: "+(fraction*100).toInt()+"%")
                TextButton(onClick={downloadJob?.cancel()}){Text("Отменить загрузку")}
            }
            downloaded?.let{ready->
                Text("Проверена сборка "+ready.release.versionName)
                Button(onClick={saveApk.launch("TrakSOS-Mini-"+ready.release.versionCode+".apk")},
                    enabled=enabled&&!working,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Сохранить проверенный APK")}
            }
            if(saving)Text("Сохраняем APK…")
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
                        finally{busy=false}
                            lastCheckMs=SystemClock.elapsedRealtime()-startedAt
                        }
                    },enabled=enabled&&!working,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(if(busy)"Проверяем…" else "Проверить обновления")}
                    if(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                        TextButton(onClick={permission.launch(Manifest.permission.POST_NOTIFICATIONS)},enabled=enabled&&!working){Text("Разрешить уведомления об обновлениях")}
                }
                if(busy){
                    Text("Проверяем только версию. Файл ещё не скачивается.",style=MaterialTheme.typography.bodySmall)
                    MiniLoadingLine()
                }
                lastCheckMs?.let{Text(miniPilotCheckDuration(it),style=MaterialTheme.typography.bodySmall)}
                if(status=="SIGNER_MISMATCH")Text("Обратитесь к администратору для перехода на совместимую сборку.",style=MaterialTheme.typography.bodySmall)
            }
            if(message.isNotEmpty())Text(message)
        }
    }
}
