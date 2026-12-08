package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun TruckOfflineDialog(vehicleLabel:String,system:TruckSystem=TruckSystem.UNKNOWN,vehicleKey:String?=null,onClose:()->Unit) {
    val context=LocalContext.current
    val prefs=remember { context.getSharedPreferences("truck_offline_observations_v1",0) }
    var protocol by remember { mutableStateOf(TruckOfflineProtocol.DM1) }
    var input by remember { mutableStateOf("") }
    var inputRevision by remember { mutableStateOf(0) }
    var source by remember { mutableStateOf("") }
    var result by remember { mutableStateOf<TruckReview?>(null) }
    var historyOpen by remember { mutableStateOf(false) }
    var clearHistoryConfirm by remember { mutableStateOf(false) }
    var vendorOpen by remember { mutableStateOf(false) }
    var saveStatus by remember { mutableStateOf("") }
    val scope=rememberCoroutineScope()
    var processing by remember{mutableStateOf(false)}
    var autoKeys by remember{mutableStateOf(emptyList<MiniGapKey>())}
    var autoSaved by remember{mutableStateOf(false)}
    var autoMessage by remember{mutableStateOf("")}
    var journal by remember {
        mutableStateOf(runCatching {
            val stored=prefs.getString("entries","[]").orEmpty()
            if(stored.length>400000) emptyList() else {
                val a=JSONArray(stored)
                (0 until minOf(a.length(),20)).mapNotNull { a.optJSONObject(it) }
            }
        }.getOrDefault(emptyList()))
    }
    var recordSaved by remember(result){mutableStateOf(false)}
    var clearMessage by remember{mutableStateOf("")}
    fun save(r:TruckReview) {
        val row=JSONObject().put("time",System.currentTimeMillis())
            .put("vehicleLabel",vehicleLabel).put("origin","MANUAL_IMPORT_UNVERIFIED")
            .put("vehicleKey",vehicleKey?:JSONObject.NULL).put("system",system.name)
            .put("scanId",java.util.UUID.randomUUID().toString())
            .put("protocol",r.protocol.name).put("outcome",r.outcome.name)
            .put("source",r.source?:JSONObject.NULL).put("rawHex",r.rawHex?:JSONObject.NULL)
            .put("unknownCount",r.unknownCount).put("rawCapture",r.rawCapture?:JSONObject.NULL)
        val next=(listOf(row)+journal).take(20)
        val a=JSONArray()
        next.forEach { a.put(it) }
        if(a.toString().length>400000){saveStatus="Лимит журнала: сохранение не выполнено";return}
        if(prefs.edit().putString("entries",a.toString()).commit()){
            journal=next
            recordSaved=true
            saveStatus="Запись добавлена в локальный журнал"
        }else saveStatus="Не удалось сохранить запись"
    }
    MiniScrollableDialog("Разбор записи грузовика",onClose,canClose=!processing,showConnection=true,spacing=8){
                Text("Ручной импорт, не живая диагностика. "+vehicleLabel)
                if(vehicleKey!=null && system!=TruckSystem.UNKNOWN)Text("Сохранение в сводку: "+system.title+" · указанный вручную источник.")
                else Text("Без локального ID машины и выбранного блока записи не объединяются в сводку.")
                OutlinedButton(onClick={vendorOpen=true},enabled=!processing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text("Справочник конкретного блока") }
                TruckOfflineProtocol.entries.forEach { p ->
                    OutlinedButton(onClick={ protocol=p;result=null;saveStatus="" },enabled=!processing,modifier=Modifier.fillMaxWidth()) {
                        Text((if(protocol==p) "✓ " else "")+p.title)
                    }
                }
                if(protocol==TruckOfflineProtocol.DM1 || protocol==TruckOfflineProtocol.DM2) {
                    Text("Вставьте полную собранную нагрузку DM, не отдельные TP-пакеты.")
                    OutlinedTextField(source,{ if(it.length<=3){source=it;result=null;saveStatus=""} },
                        label={Text("Адрес источника SA (0–253)")},singleLine=true,enabled=!processing)
                }
                if(protocol==TruckOfflineProtocol.CAN_CAPTURE) {
                    Text("Нормализованная запись одной шины: время в мс, 8 HEX-цифр CAN ID (29 бит), затем байты. Не исходный формат Autocom.")
                    Text("Пример: 0 18FECA03 00 FF 9D 00 03 01 FF FF")
                    Text("Также принимается классическая запись candump одной шины, до 512 кадров.")
                }
                // Cancel an outstanding picker/read when the protocol, edit or decode changes.
                key(protocol,inputRevision,processing){
                    MiniTextImportButton("Загрузить текстовый файл",TruckOfflineReview.MAX_INPUT,!processing,
                        validate=if(protocol==TruckOfflineProtocol.CAN_CAPTURE) TruckCanCapture::acceptsFile else { _ -> true }){loaded->
                        input=loaded;result=null;saveStatus=""
                    }
                }
                OutlinedTextField(input,{ if(it.length<=TruckOfflineReview.MAX_INPUT){input=it;inputRevision++;result=null;saveStatus=""} },
                    label={Text(if(protocol==TruckOfflineProtocol.CAN_CAPTURE) "Строки записи CAN" else "HEX-данные ответа")},enabled=!processing,minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
                Button(onClick={
                    val chosen=protocol;val raw=input;val sa=source
                    processing=true;result=null;autoMessage="";autoSaved=false;autoKeys=emptyList()
                    scope.launch{
                        try{
                            val review=withContext(Dispatchers.Default){when(chosen){
                                TruckOfflineProtocol.DM1 -> AutocomTruckReadCore.decode(TruckReadMode.J1939_ACTIVE,raw,sa)
                                TruckOfflineProtocol.DM2 -> AutocomTruckReadCore.decode(TruckReadMode.J1939_PREVIOUS,raw,sa)
                                TruckOfflineProtocol.UDS -> AutocomTruckReadCore.decode(TruckReadMode.UDS_DTC,raw,sa)
                                TruckOfflineProtocol.CAN_CAPTURE -> AutocomTruckReadCore.decodeCan(raw)
                                TruckOfflineProtocol.J1587 -> TruckOfflineReview.decode(chosen,raw,sa)
                            }}
                            val keys=MiniAutomaticGapJournal.truck(review)
                            val ok=withContext(Dispatchers.IO){keys.isEmpty()||MiniGapStore(context).saveBatch(keys)}
                            result=review;saveStatus="";autoKeys=keys;autoSaved=ok
                            autoMessage=MiniAutomaticGapJournal.message(keys,ok)
                        }catch(e:CancellationException){throw e}
                        catch(_:Exception){autoMessage="Разбор или сохранение не выполнены. Повторите."}
                        finally{processing=false}
                    }
                },enabled=input.isNotBlank()&&!processing,modifier=Modifier.fillMaxWidth()){Text("Разобрать запись")}
                if(processing)LinearProgressIndicator(Modifier.fillMaxWidth())
                if(autoMessage.isNotEmpty())Text(autoMessage)
                if(!autoSaved&&autoKeys.isNotEmpty())OutlinedButton(onClick={
                    processing=true;val keys=autoKeys
                    scope.launch{try{autoSaved=withContext(Dispatchers.IO){MiniGapStore(context).saveBatch(keys)};autoMessage=MiniAutomaticGapJournal.message(keys,autoSaved)}finally{processing=false}}
                },enabled=!processing,modifier=Modifier.fillMaxWidth()){Text("Повторить сохранение журнала")}
                result?.let { r ->
                    Text(when(r.outcome) {
                        TruckReviewOutcome.RECORDS -> "Получены коды; расшифровка производителя не подтверждена"
                        TruckReviewOutcome.EMPTY_OBSERVATION -> "Пустой ответ этого источника, не проверка всей машины"
                        TruckReviewOutcome.COUNT_ONLY -> "Получено только количество, не список"
                        TruckReviewOutcome.NEGATIVE -> "Отрицательный ответ"
                        TruckReviewOutcome.UNSUPPORTED -> "Формат пока не поддерживается"
                        TruckReviewOutcome.INVALID -> "Некорректные или неполные данные"
                        TruckReviewOutcome.PARTIAL -> "Неполная запись: результаты только по полученным ответам"
                        TruckReviewOutcome.NO_OBSERVATION -> "В записи нет ответов DM1/DM2; состояние ЭБУ неизвестно"
                    })
                    r.source?.let { Text(it) }
                    val cards=remember(r,system){
                        if(r.outcome==TruckReviewOutcome.RECORDS)
                            MiniFaultPresentation.direct(r.protocol,r.rawHex,r.source,system) else emptyList()
                    }
                    MiniImportedFaultCards(cards,r.details)
                    Text("Кодов без подтверждённой расшифровки: "+r.unknownCount)
                    OutlinedButton(onClick={save(r)},enabled=!recordSaved&&!processing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text(if(recordSaved)"Сохранено в журнал" else "Сохранить в журнал")
                    }
                    if(saveStatus.isNotEmpty()) Text(saveStatus)
                }
                HorizontalDivider()
                OutlinedButton(onClick={historyOpen=!historyOpen},modifier=Modifier.fillMaxWidth()){
                    Text("Локальный журнал ("+journal.size+")")
                }
                if(historyOpen) {
                    if(journal.isEmpty()) Text("Пока нет записей")
                    journal.forEach { row ->
                        var expanded by remember(row) { mutableStateOf(false) }
                        TextButton(onClick={expanded=!expanded}){
                            Text(row.optString("protocol")+" / "+row.optString("outcome")+" / "+row.optString("vehicleLabel"))
                        }
                        if(expanded) {
                            Text("Ручной импорт · "+java.text.DateFormat.getDateTimeInstance().format(java.util.Date(row.optLong("time"))))
                            Text("Источник: "+row.optString("source"))
                            if(!row.isNull("rawCapture")) Text("CAN:\n"+row.optString("rawCapture"))
                            else if(!row.isNull("rawHex")) Text("HEX: "+row.optString("rawHex"))
                            Text("Без подтверждённой расшифровки: "+row.optInt("unknownCount"))
                        }
                    }
                    OutlinedButton(onClick={clearHistoryConfirm=true},enabled=!processing&&journal.isNotEmpty(),
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text("Очистить локальный журнал")
                    }
                }
                if(clearMessage.isNotEmpty())Text(clearMessage)
                Text("Хранятся до 20 последних записей только на телефоне. Не вводите VIN или персональные данные.")
    }
    if(vendorOpen) TruckVendorDtcDialog { vendorOpen=false }
    if(clearHistoryConfirm)AlertDialog(onDismissRequest={clearHistoryConfirm=false},title={Text("Очистить локальный журнал?")},
        text={Text("Все сохранённые наблюдения этого журнала будут удалены с телефона.")},
        confirmButton={TextButton(onClick={
            clearHistoryConfirm=false
            if(prefs.edit().remove("entries").commit()){journal=emptyList();clearMessage="Журнал очищен"}
            else clearMessage="Не удалось очистить журнал"
        }){Text("Очистить")}},dismissButton={TextButton(onClick={clearHistoryConfirm=false}){Text("Отмена")}})
}
