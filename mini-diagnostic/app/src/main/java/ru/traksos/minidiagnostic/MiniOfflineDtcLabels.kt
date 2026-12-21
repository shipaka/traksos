package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun MiniOfflineDtcLabels(query:MiniDtcQuery,code:MiniImportedFaultCode,ecu:String,online:Boolean,connectionEpoch:Long,now:Long){
    val c=LocalContext.current
    val current=MiniOfflineDtcScope.from(query)
    Text("Подписи кодов без интернета",style=MaterialTheme.typography.titleMedium)
    if(current==null)Text("Для пакета укажите точные марку, модель, год и вариант ЭБУ.")
    else key(current){
        var requested by remember{mutableStateOf(false)}
        var attempt by remember{mutableLongStateOf(0L)}
        var pack by remember{mutableStateOf<MiniOfflineDtcPack?>(null)}
        var loadedInEpoch by remember{mutableLongStateOf(-1L)}
        var busy by remember{mutableStateOf(false)}
        var note by remember{mutableStateOf("")}
        LaunchedEffect(current,attempt,connectionEpoch){
            pack=null;note="";busy=true
            val explicitlyRequested=requested
            try {
                val result=withContext(Dispatchers.IO){
                    MiniPrivateHistory.offlineTechBaseDtcPack(c,current,online,explicitlyRequested)
                }
                pack=result;loadedInEpoch=connectionEpoch
                if(result!=null)note=if(online)"Пакет сохранён на устройстве." else "Офлайн-пакет · актуальность не проверена."
                else if(explicitlyRequested)note="Пакет не сохранён."
                requested=false
            } catch(e:CancellationException){throw e}
            catch(e:Exception){
                requested=false
                note=when((e as? MiniPrivateHistory.MiniHttpFailure)?.status){
                    404->"Для точной комплектации пакет пока недоступен."
                    409->"Пакет превышает ограничения офлайн-загрузки."
                    401,403->"Доступ к пакету не подтверждён."
                    else->"Не удалось прочитать или скачать пакет."
                }
            } finally{busy=false}
        }
        OutlinedButton(onClick={requested=true;++attempt},enabled=online&&!busy,
            modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("traksos_mini_offline_dtc_download")){
            Text("Скачать пакет для выбранной модели")
        }
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(pack?.let{it.expiry<=now}==true)Text("Срок пакета истёк. Подключитесь к интернету и скачайте его заново.")
        else if(note.isNotEmpty())Text(note,style=MaterialTheme.typography.bodySmall)
        pack?.takeIf{loadedInEpoch==connectionEpoch&&it.expiry>now}?.let{
            val label=it.label(code,ecu)
            Text(label?:"Точной подписи для этого кода и ЭБУ в пакете нет.",
                modifier=Modifier.testTag("traksos_mini_offline_dtc_label"))
        }
    }
}

@Composable
internal fun MiniClearOfflineDtcLabelsButton(onCleared:()->Unit,cleared:Boolean){
    val c=LocalContext.current
    OutlinedButton(onClick={MiniOfflineDtcStore.clear(c);onCleared()},
        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("traksos_mini_offline_dtc_clear")){
        Text("Очистить кэш подписей")
    }
    if(cleared)Text("Очистка не затрагивает журналы диагностики и настройки.",style=MaterialTheme.typography.bodySmall)
}
