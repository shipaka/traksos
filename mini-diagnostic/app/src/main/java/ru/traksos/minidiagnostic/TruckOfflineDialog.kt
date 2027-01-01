package ru.traksos.minidiagnostic

import android.content.Intent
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
    val store=remember(context){MiniTruckObservationStore(context)}
    var protocol by remember { mutableStateOf(TruckOfflineProtocol.DM1) }
    var input by remember { mutableStateOf("") }
    var inputRevision by remember { mutableStateOf(0) }
    var source by remember { mutableStateOf("") }
    var result by remember { mutableStateOf<TruckReview?>(null) }
    var historyOpen by remember { mutableStateOf(false) }
    var clearHistoryConfirm by remember { mutableStateOf(false) }
    var vendorOpen by remember { mutableStateOf(false) }
    var bitsOpen by remember { mutableStateOf(false) }
    var saveStatus by remember { mutableStateOf("") }
    val scope=rememberCoroutineScope()
    var processing by remember{mutableStateOf(false)}
    var autoKeys by remember{mutableStateOf(emptyList<MiniGapKey>())}
    var autoSaved by remember{mutableStateOf(false)}
    var autoMessage by remember{mutableStateOf("")}
    var journalRead by remember{mutableStateOf<Result<List<JSONObject>>?>(null)}
    val journal=journalRead?.getOrNull().orEmpty()
    val journalFailed=journalRead?.isFailure==true
    var historyPage by remember{mutableIntStateOf(0)}
    LaunchedEffect(store){journalRead=withContext(Dispatchers.IO){store.read()}}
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
        processing=true
        scope.launch{try{
            val saved=withContext(Dispatchers.IO){store.append(row)}
            if(saved.isSuccess){
                journalRead=saved;recordSaved=true;historyPage=0
                saveStatus="Запись добавлена в локальный журнал"
            }else{
                journalRead=withContext(Dispatchers.IO){store.read()}
                saveStatus=if(saved.exceptionOrNull()?.message in listOf("HISTORY_LIMIT","HISTORY_SIZE"))
                    "Лимит журнала: запись не сохранена. Старые записи не удалены."
                    else "Не удалось сохранить запись. Старые записи не удалены."
            }
        }finally{processing=false}}
    }
    MiniScrollableDialog("Разбор записи грузовика",onClose,canClose=!processing,showConnection=true,spacing=8){
                Text("Ручной импорт, не живая диагностика. "+vehicleLabel)
                if(vehicleKey!=null && system!=TruckSystem.UNKNOWN)Text("Сохранение в сводку: "+system.title+" · указанный вручную источник.")
                else Text("Без локального ID машины и выбранного блока записи не объединяются в сводку.")
                OutlinedButton(onClick={vendorOpen=true},enabled=!processing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text("Справочник конкретного блока") }
                MiniJ1587Entry(!processing, if (protocol == TruckOfflineProtocol.J1587 && input.length <= 16384) {
                    if (input.lineSequence().first().trim() == "PID192:")
                        input.lineSequence().drop(1).filter { it.isNotBlank() }.joinToString(" + ")
                    else input
                } else "")
                MiniParameterPanel(!processing)
                OutlinedButton(onClick={bitsOpen=true},enabled=!processing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text("J1939 · состояния по записи") }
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
                if(protocol==TruckOfflineProtocol.J1587) {
                    Text("Один кадр с контрольной суммой. PID 194 передаёт ошибки, PID 243 описывает компонент. Для секций укажите PID192: на первой строке и затем каждый кадр с контрольной суммой на отдельной строке.")
                }
                if(protocol==TruckOfflineProtocol.CAN_CAPTURE) {
                    Text("Нормализованная запись одной шины: время в мс, 8 HEX-цифр CAN ID (29 бит), затем байты. Не исходный формат Autocom.")
                    Text("Пример: 0 18FECA03 00 FF 9D 00 03 01 FF FF")
                    Text("Также принимается candump одной шины, до 512 кадров. Mini распознаёт заявки адресов NAME, идентификацию компонентов CI, стоп-кадры DM4 и DM25 и схему DM24.")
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
                    if(r.identificationOnly)Text("Идентификация компонента J1587")
                    else Text(when(r.outcome) {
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
                        if(r.outcome==TruckReviewOutcome.RECORDS && !r.identificationOnly)
                            MiniFaultPresentation.direct(r.protocol,r.rawHex,r.source,system) else emptyList()
                    }
                    MiniImportedFaultCards(cards,r.details)
                    if(r.networkDetails.isNotEmpty()) key(r) {
                        var expanded by remember { mutableStateOf(false) }
                        var start by remember { mutableIntStateOf(0) }
                        val rows=r.networkDetails
                        OutlinedButton(onClick={expanded=!expanded},modifier=Modifier.fillMaxWidth()) {
                            Text(if(expanded) "Скрыть подробности J1939" else "Блоки, запросы и стоп-кадры J1939 · ${rows.size}")
                        }
                        if(expanded) {
                            Text("NAME описывает заявленный блок. Снимок показывает условия в момент ошибки. Запрос не подтверждает ответ. Статус ошибки смотрите по DM1 и DM2.")
                            rows.drop(start).take(6).forEach { line ->
                                HorizontalDivider()
                                Text(line,style=MaterialTheme.typography.bodyMedium)
                            }
                            if(rows.size>6) Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                                TextButton(enabled=start>0,onClick={start-=6}){Text("Назад")}
                                Text("${start+1}–${minOf(start+6,rows.size)} из ${rows.size}")
                                TextButton(enabled=start+6<rows.size,onClick={start+=6}){Text("Далее")}
                            }
                        }
                    }
                    val typed=remember(r){if(r.outcome==TruckReviewOutcome.RECORDS && !r.identificationOnly)miniOfflineTypedCodes(r.protocol,r.rawHex,r.source) else emptyList()}
                    if(typed.isNotEmpty())key(r){
                        var titlePackOpen by remember{mutableStateOf(false)}
                        OutlinedButton(onClick={titlePackOpen=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                            Text("Подписи кодов без интернета")
                        }
                        if(titlePackOpen)MiniOfflineDtcLabels(typed){titlePackOpen=false}
                    }
                    if(!r.identificationOnly){
                        Text("Кодов без подтверждённой расшифровки: "+r.unknownCount)
                        OutlinedButton(onClick={save(r)},enabled=!recordSaved&&!processing,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                            Text(if(recordSaved)"Сохранено в журнал" else "Сохранить в журнал")
                        }
                        if(saveStatus.isNotEmpty()) Text(saveStatus)
                    }
                }
                HorizontalDivider()
                OutlinedButton(onClick={historyOpen=!historyOpen},modifier=Modifier.fillMaxWidth()){
                    Text(if(journalFailed)"Локальный журнал · ошибка чтения" else if(journalRead==null)"Локальный журнал · загрузка" else "Локальный журнал ("+journal.size+")")
                }
                if(historyOpen) {
                    if(journalFailed){
                        Text("Не удалось прочитать журнал. Данные не удалены.",color=MaterialTheme.colorScheme.error)
                        OutlinedButton(onClick={scope.launch{journalRead=withContext(Dispatchers.IO){store.read()}}},enabled=!processing){Text("Повторить чтение")}
                    }else if(journalRead==null)Text("Загрузка…")
                    else if(journal.isEmpty())Text("Пока нет записей")
                    val size=MiniTruckObservationStore.PAGE_SIZE
                    val lastPage=(journal.size.coerceAtLeast(1)-1)/size
                    val page=historyPage.coerceIn(0,lastPage)
                    journal.drop(page*size).take(size).forEach { row ->
                        var expanded by remember(row) { mutableStateOf(false) }
                        TextButton(onClick={expanded=!expanded}){
                            Text(row.optString("protocol")+" / "+row.optString("outcome")+" / "+row.optString("vehicleLabel"))
                        }
                        if(expanded) {
                            Text("Ручной импорт · "+java.text.DateFormat.getDateTimeInstance().format(java.util.Date(row.optLong("time"))))
                            Text("Источник: "+row.optString("source"))
                            if(!row.isNull("rawCapture")) Text((if(row.optString("protocol")==TruckOfflineProtocol.J1587.name) "J1587" else "CAN")+":\n"+row.optString("rawCapture"))
                            else if(!row.isNull("rawHex")) Text("HEX: "+row.optString("rawHex"))
                            Text("Без подтверждённой расшифровки: "+row.optInt("unknownCount"))
                        }
                    }
                    if(lastPage>0)Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                        TextButton(onClick={historyPage=page-1},enabled=page>0){Text("Назад")}
                        Text("${page+1} / ${lastPage+1}")
                        TextButton(onClick={historyPage=page+1},enabled=page<lastPage){Text("Далее")}
                    }
                    OutlinedButton(onClick={
                        // Deliberately omit vehicle ID/label, raw messages, timestamps, account and adapter IDs.
                        val groups=journal.groupingBy{row->
                            val p=TruckOfflineProtocol.entries.firstOrNull{it.name==row.optString("protocol")}?.name?:"UNKNOWN"
                            val block=TruckSystem.entries.firstOrNull{it.name==row.optString("system")}?.name?:"UNKNOWN"
                            val outcome=TruckReviewOutcome.entries.firstOrNull{it.name==row.optString("outcome")}?.name?:"UNKNOWN"
                            "$p | $block | $outcome"
                        }.eachCount().toSortedMap()
                        val summary="TrakSOS Mini · ручной импорт, не живой опрос\n"+groups.entries.joinToString("\n"){(k,v)->"$k: $v"}
                        val intent=Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,summary)
                        clearMessage=if(runCatching{context.startActivity(Intent.createChooser(intent,"Отправить статистику протоколов"))}.isSuccess)
                            "Выберите получателя. Отправка не автоматическая." else "Не удалось открыть меню отправки."
                    },enabled=!processing&&!journalFailed&&journal.isNotEmpty(),modifier=Modifier.fillMaxWidth()){Text("Выгрузить обезличенную статистику протоколов")}
                    Text("Без VIN, ID машины, исходных HEX/CAN и персональных данных.",style=MaterialTheme.typography.bodySmall)
                    OutlinedButton(onClick={clearHistoryConfirm=true},enabled=!processing&&!journalFailed&&journal.isNotEmpty(),
                        modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                        Text("Очистить локальный журнал")
                    }
                }
                if(clearMessage.isNotEmpty())Text(clearMessage)
                Text("Хранятся до ${MiniTruckObservationStore.LIMIT} записей только на телефоне. При заполнении старые записи не удаляются. Не вводите VIN или персональные данные.")
    }
    if(bitsOpen) J1939BitDialog { bitsOpen=false }
    if(vendorOpen) TruckVendorDtcDialog { vendorOpen=false }
    if(clearHistoryConfirm)AlertDialog(onDismissRequest={clearHistoryConfirm=false},title={Text("Очистить локальный журнал?")},
        text={Text("Все сохранённые наблюдения этого журнала будут удалены с телефона.")},
        confirmButton={TextButton(onClick={
            clearHistoryConfirm=false
            processing=true
            scope.launch{try{
                val ok=withContext(Dispatchers.IO){store.clear()}
                journalRead=withContext(Dispatchers.IO){store.read()}
                historyPage=0
                clearMessage=if(ok)"Журнал очищен" else "Не удалось очистить журнал"
            }finally{processing=false}}
        }){Text("Очистить")}},dismissButton={TextButton(onClick={clearHistoryConfirm=false}){Text("Отмена")}})
}
