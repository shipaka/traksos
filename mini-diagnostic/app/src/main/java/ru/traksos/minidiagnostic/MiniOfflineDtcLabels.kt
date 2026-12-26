package ru.traksos.minidiagnostic

import android.net.ConnectivityManager
import android.content.SharedPreferences
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.withContext

// Typed application records only. Deliberately never derive an OEM identity
// from display text, standard SPN names, generic system label or SA alone.
internal fun miniOfflineTypedCodes(protocol:TruckOfflineProtocol,hex:String?,source:String?):List<MiniOfflineDtcCode>{
    val raw=hex.orEmpty()
    if(raw.length !in 2..8190||raw.length%2!=0||!raw.matches(Regex("[0-9A-Fa-f]+")))return emptyList()
    val data=raw.chunked(2).map{it.toInt(16).toByte()}.toByteArray()
    val codes=when(protocol){
        TruckOfflineProtocol.DM1,TruckOfflineProtocol.DM2->{
            val sa=source.orEmpty().removePrefix("SA ").trim().toIntOrNull()?:return emptyList()
            val dm=TruckJ1939.decode(if(protocol==TruckOfflineProtocol.DM1)65226 else 65227,sa,data)?:return emptyList()
            dm.codes.mapNotNull{d->d.spn?.let{MiniOfflineDtcCode("J1939","$it:"+d.fmi)}}
        }
        TruckOfflineProtocol.UDS->(WwhTruckReport.decode(data)?.entries?.map{it.dtc}
            ?:(UdsDtcDecoder.decode(data) as? UdsDtcResponse.Report)?.records.orEmpty()).map{MiniOfflineDtcCode("UDS",it.code)}
        else->emptyList()
    }
    return codes.filter{it.valid()}.distinct()
}

@Composable
internal fun MiniOfflineDtcLabels(codes:List<MiniOfflineDtcCode>,onClose:()->Unit){
    val c=LocalContext.current
    val cm=remember(c){c.getSystemService(ConnectivityManager::class.java)}
    val preferences=remember(c){c.getSharedPreferences("mini_private_history_v1",android.content.Context.MODE_PRIVATE)}
    var accountEpoch by remember{mutableLongStateOf(0L)}
    val clearEpoch by MiniOfflineDtcStore.changeEpoch.collectAsState()
    var online by remember(cm){mutableStateOf(miniHasServerNetwork(cm))}
    var networkEpoch by remember{mutableLongStateOf(0L)}
    var now by remember{mutableLongStateOf(System.currentTimeMillis())}
    DisposableEffect(preferences){
        val listener=SharedPreferences.OnSharedPreferenceChangeListener{_,name->
            if(name==null||name in setOf("account","key","expiry"))++accountEpoch
        }
        preferences.registerOnSharedPreferenceChangeListener(listener)
        onDispose{preferences.unregisterOnSharedPreferenceChangeListener(listener)}
    }
    LaunchedEffect(cm){miniSharedNetworkChanges(cm).collect{if(online!=it){online=it;++networkEpoch}}}
    LaunchedEffect(c){while(true){now=System.currentTimeMillis();delay(1000)}}
    val allowed=MiniPrivateHistory.linked(c)&&MiniPrivateHistory.expiry(c)>now
    MiniReferenceScreen("Короткие подписи кодов",onClose,Modifier.testTag("traksos_mini_offline_dtc")){
        Text("Из ручного импорта. Указанная вами машина и ЭБУ не подтверждены самим подключением.")
        if(!allowed){Text("Требуется действующая привязанная подписка водителя. Встроенные расшифровки остаются доступны.")}
        else key(accountEpoch,allowed){
            var kind by remember{mutableStateOf("truck")}
            var make by remember{mutableStateOf("")}
            var model by remember{mutableStateOf("")}
            var year by remember{mutableStateOf("")}
            var generation by remember{mutableStateOf("")}
            var variant by remember{mutableStateOf("")}
            var maker by remember{mutableStateOf("")}
            var ecu by remember{mutableStateOf("")}
            val current=MiniOfflineDtcScope.from(kind,make.trim(),model.trim(),year,variant.trim(),generation.trim())
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                FilterChip(kind=="truck",{kind="truck"},{Text("Грузовик")})
                FilterChip(kind=="trailer",{kind="trailer"},{Text("Прицеп")})
            }
            OutlinedTextField(make,{make=miniDtcRetainInvalidInput(it)},label={Text("Марка машины")},singleLine=true,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(model,{model=miniDtcRetainInvalidInput(it)},label={Text("Модель")},singleLine=true,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(year,{year=miniDtcRetainInvalidInput(it)},label={Text("Год")},singleLine=true,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(generation,{generation=miniDtcRetainInvalidInput(it)},label={Text("Поколение")},singleLine=true,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(variant,{variant=miniDtcRetainInvalidInput(it)},label={Text("Вариант ЭБУ")},singleLine=true,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(maker,{maker=miniDtcRetainInvalidInput(it)},label={Text("Производитель источника DTC")},singleLine=true,modifier=Modifier.fillMaxWidth())
            OutlinedTextField(ecu,{ecu=miniDtcRetainInvalidInput(it)},label={Text("Точное обозначение ЭБУ")},singleLine=true,modifier=Modifier.fillMaxWidth())
            Text("Без точных сведений не выбирайте похожий блок. Название производителя ЭБУ не подставляется из марки машины.")
            if(current!=null)key(current,accountEpoch,clearEpoch){
                var attempt by remember{mutableLongStateOf(0)}
                var requested by remember{mutableStateOf(false)}
                var pack by remember{mutableStateOf<MiniOfflineDtcPack?>(null)}
                var busy by remember{mutableStateOf(false)}
                var note by remember{mutableStateOf("")}
                var loadedNetwork by remember{mutableLongStateOf(-1)}
                LaunchedEffect(current,attempt,networkEpoch){
                    pack=null;note="";busy=true
                    val explicit=requested
                    requested=false
                    try{
                        pack=withContext(Dispatchers.IO){
                            MiniPrivateHistory.offlineTechBaseDtcPack(c,current,online,explicit)
                        }
                        loadedNetwork=networkEpoch
                        note=when{
                            pack!=null&&!online->"Офлайн-пакет: проверка доступа при подключении."
                            pack!=null->"Пакет сохранён на устройстве."
                            explicit->"Пакет не сохранён."
                            else->"Нет сохранённого пакета."
                        }
                    }catch(e:CancellationException){throw e}
                    catch(e:Exception){note=when((e as? MiniPrivateHistory.MiniHttpFailure)?.status){
                        404->"Для точной комплектации пакет недоступен."
                        409->"Пакет превышает ограничения офлайн-загрузки."
                        401,403->"Доступ к пакету не подтверждён."
                        else->"Не удалось подтвердить или прочитать пакет."
                    }}finally{busy=false}
                }
                OutlinedButton(onClick={requested=true;++attempt},enabled=online&&!busy,
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("traksos_mini_offline_dtc_download")){
                    Text("Скачать подписи для модели")
                }
                if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
                if(note.isNotEmpty())Text(note,style=MaterialTheme.typography.bodySmall)
                pack?.takeIf{it.expiry>now&&it.expiry<=MiniPrivateHistory.expiry(c)&&loadedNetwork==networkEpoch}?.let{data->
                    codes.take(512).forEach{code->
                        val identity=MiniOfflineDtcIdentity(code,maker.trim(),ecu.trim())
                        val label=data.label(identity)
                        Text(code.protocol+" · "+code.code+": "+(label?:"Точная подпись для указанного источника не найдена"),
                            modifier=Modifier.testTag("traksos_mini_offline_dtc_label"))
                    }
                }
            }else Text("Для пакета укажите все поля машины и вариант ЭБУ.")
        }
        OutlinedButton(onClick={MiniOfflineDtcStore.clear(c)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)
            .testTag("traksos_mini_offline_dtc_clear")){Text("Очистить кэш подписей")}
        Text("Очистка не затрагивает журналы диагностики.")
    }
}
