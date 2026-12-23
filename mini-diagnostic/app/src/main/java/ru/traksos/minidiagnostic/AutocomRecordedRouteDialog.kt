package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.CancellationException
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

@Composable
fun AutocomRecordedRouteDialog(kind: VehicleKind, vehicleLabel: String, onClose: () -> Unit) {
    val context=LocalContext.current
    val store=remember(context){MiniReportStore(context)}
    var historyRead by remember { mutableStateOf<Result<List<MiniRecordedReport>>?>(null) }
    val history=historyRead?.getOrNull().orEmpty()
    val historyFailed=historyRead?.isFailure==true
    var historyPage by remember { mutableIntStateOf(0) }
    var historyMessage by remember { mutableStateOf("") }
    LaunchedEffect(store){historyRead=withContext(Dispatchers.IO){store.read()}}
    LaunchedEffect(history.size){historyPage=historyPage.coerceIn(0,MiniReportHistory.lastPage(history.size))}
    var historyOpen by remember { mutableStateOf(false) }
    var clearHistoryConfirm by remember { mutableStateOf(false) }
    var expandedId by remember { mutableStateOf<String?>(null) }
    var origin by remember(kind) { mutableStateOf(MiniCaptureOrigin.UNKNOWN) }
    var saved by remember(kind) { mutableStateOf(false) }
    var pendingSummary by remember(kind){mutableStateOf<MiniRecordedReport?>(null)}
    var saveMessage by remember(kind) { mutableStateOf("") }
    var route by remember(kind) { mutableStateOf(AutocomRecordedRouter.routes(kind).last()) }
    var format by remember(kind) { mutableStateOf(AutocomRecordedFormat.UNKNOWN) }
    val canSaveToVehicleHistory = AutocomRecordedRouter.canSaveToVehicleHistory(format)
    var input by remember(kind) { mutableStateOf("") }
    var source by remember(kind) { mutableStateOf("") }
    var result by remember(kind) { mutableStateOf<AutocomRecordedResult?>(null) }
    var privateOpen by remember(kind,vehicleLabel,format) { mutableStateOf(false) }
    var privateSaved by remember { mutableStateOf(false) }
    var resultTime by remember { mutableLongStateOf(0L) }
    var autoKeys by remember { mutableStateOf(emptyList<MiniGapKey>()) }
    var autoSaved by remember { mutableStateOf(false) }
    var autoMessage by remember { mutableStateOf("") }
    var gapsOpen by remember { mutableStateOf(false) }
    val scope=rememberCoroutineScope()
    var fileBusy by remember { mutableStateOf(false) }
    var fileMessage by remember { mutableStateOf("") }
    val filePicker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val cdpText = format == AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII
        if(uri!=null && !fileBusy &&
            (cdpText || format in listOf(AutocomRecordedFormat.CAN_WINDOW_J1939,AutocomRecordedFormat.CAN_WINDOW_UDS))){
            val chosenRoute=route
            val chosenFormat=format
            fileBusy=true;fileMessage="";result=null
            if(cdpText){input="";saved=false;saveMessage=""}
            scope.launch {
                try {
                    val parsed=withContext(Dispatchers.IO){
                        context.contentResolver.openInputStream(uri)?.use { stream ->
                            if(cdpText) Mp3RecordedParameters.read(stream) else MiniCaptureBinary.read(stream)
                        }
                    }
                    if(route==chosenRoute && format==chosenFormat){
                        if(parsed==null)fileMessage=if(cdpText)
                            "TXT отклонён: ожидается один-два списка DTC или 1–5 пар параметров Actros MP3 одного блока."
                            else "Файл отклонён: размер, CRC, порядок или неполное окно"
                        else {
                            input=parsed;result=null;saved=false;saveMessage=""
                            fileMessage=if(cdpText) "TXT загружен для офлайн-разбора; источник не подтверждён."
                                else "Контейнер разобран; источник не подтверждён"
                        }
                    }
                } catch(e:CancellationException){throw e}
                catch(_:Exception){fileMessage="Не удалось прочитать файл"}
                finally{fileBusy=false}
            }
        }
    }
    MiniScrollableDialog("Разбор по маршруту",onClose,canClose=!fileBusy,showConnection=true,spacing=8){
            Text(kind.title + " · " + AutocomRecordedRouter.captureContextLabel(format,vehicleLabel))
            if(!canSaveToVehicleHistory) Text("Запись не привязывается к выбранной машине и не отправляется в её историю.")
            Text("Ручной импорт. Выбор разъёма и формата не подтверждает совместимость. Не подключайте неподтверждённый кабель.")
            AutocomRecordedRouter.routes(kind).forEach { option ->
                OutlinedButton(onClick={
                    route=option;format=AutocomRecordedFormat.UNKNOWN;input="";source="";result=null;fileMessage=""
                },enabled=!fileBusy,modifier=Modifier.fillMaxWidth()) { Text((if(route==option) "✓ " else "")+option.title) }
            }
            if(route==AutocomRecordedRoute.TRAILER_FRONT)
                Text("Для ISO 7638 требуется проверенный преобразователь ISO 11992. Импорт UDS/ISO-TP допустим только для готовой записи, формат которой установлен независимо; это не декодер ISO 11992 и не подтверждение совместимости.")
            if(route==AutocomRecordedRoute.TRAILER_DIRECT)
                Text("CAN и K-line — только готовые записи известного формата. Выбор сервисного порта не определяет распиновку или протокол.")
            Text("Происхождение импортируемой записи")
            MiniCaptureOrigin.entries.forEach { option ->
                TextButton(enabled=!fileBusy,onClick={origin=option;result=null;saved=false;saveMessage=""}) {
                    Text((if(origin==option)"✓ " else "")+option.title)
                }
            }
            Text("Выбор адаптера на главном экране не доказывает происхождение записи.")
            Text("Формат готовой записи")
            AutocomRecordedRouter.formats(route).forEach { option ->
                TextButton(onClick={format=option;input="";source="";result=null;fileMessage=""},enabled=!fileBusy) {
                    Text((if(format==option) "✓ " else "")+option.title)
                }
            }
            if(format==AutocomRecordedFormat.J1939_DM1 || format==AutocomRecordedFormat.J1939_DM2) {
                OutlinedTextField(source,{if(it.length<=3){source=it;result=null}},
                    label={Text("Адрес источника SA, 0–253")},singleLine=true,enabled=!fileBusy)
            }
            if(format==AutocomRecordedFormat.UDS_ISOTP || format==AutocomRecordedFormat.CAN_ENVELOPE_UDS || format==AutocomRecordedFormat.CAN_WINDOW_UDS) {
                OutlinedTextField(source,{if(it.length<=160){source=it;result=null}},label={Text("CAN ID ответов, через запятую")},singleLine=true,enabled=!fileBusy)
            }
            if(format==AutocomRecordedFormat.KWP_TRACE) {
                OutlinedTextField(source,{if(it.length<=16){source=it;result=null}},label={Text("Адрес тестера и ЭБУ: HEX HEX")},singleLine=true,enabled=!fileBusy)
            }
            Text(when(format) {
                AutocomRecordedFormat.UDS_IDENTITY -> "Готовые UDS PDU: время в мс, заявленный CAN ID ответа (одинаковый в TX/RX), TX или RX, слитный HEX. Один DID из списка F187/F189/F18A/F191–F195. Не VIN и не серийный номер."
                AutocomRecordedFormat.CAN_WINDOW_J1939, AutocomRecordedFormat.CAN_WINDOW_UDS -> "Заголовок TCWINDOW1: число кадров, потери, ошибки, незавершённость (через пробел). Далее TC v1 HEX по строкам. Только ручной импорт; счётчики не аутентифицированы."
                AutocomRecordedFormat.CAN_ENVELOPE_J1939, AutocomRecordedFormat.CAN_ENVELOPE_UDS -> "Внутренний формат CAN-записи TrakSOS: 28 байт / 56 HEX-символов на строку. Не нативный лог Autocom. Контроль CRC и непрерывности."
                AutocomRecordedFormat.UDS_ISOTP -> "Одна шина Classical CAN, normal addressing. Время в мс, 3 или 8 HEX-цифр CAN ID, байты. Укажите адреса ответов из документации; Flow Control не проверяется."
                AutocomRecordedFormat.J1939_INVENTORY -> "Импорт одной шины J1939: время в мс, 8 HEX-цифр CAN ID, байты. NAME и DM учитываются по адресам; модель блока не определяется автоматически."
                AutocomRecordedFormat.J1939_CAPTURE -> "Время в мс, 8 HEX-цифр CAN ID, байты; одна шина."
                AutocomRecordedFormat.KWP_PASSIVE -> "KLINE1 число_фрагментов потери ошибки незавершённость; затем строки время_мс HEX (до 32 байт). Начало на известной границе кадра, без TX/RX и без инициализации."
                AutocomRecordedFormat.KWP_TRACE -> "Запись с известной границы кадра: время мс, TX/RX, слитный HEX. Физические адреса задаются вручную; без эха, инициализации и нативного формата Autocom."
                AutocomRecordedFormat.KWP -> "Полный кадр с контрольной суммой; без интерпретации DTC."
                AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII -> "Вставьте один-два списка ошибок с подробными ответами или до пяти пар параметров одного блока из одного USB-захвата по порядку. Формат каждой пары: TX номер_кадра запрос и RX номер_кадра ответ. Принадлежность ответа выбранному блоку отдельно не проверяется. Поддерживаются MR, БС, GS, FR, INS, подвеска, FM, GM и EAPU Actros MP3. Команды не отправляются."
                AutocomRecordedFormat.UNKNOWN -> "Неизвестный формат не преобразуется в коды ошибок."
                else -> "Полный собранный ответ в HEX, не исходный экспорт Autocom."
            })
            if(format in listOf(AutocomRecordedFormat.CAN_WINDOW_J1939,AutocomRecordedFormat.CAN_WINDOW_UDS)){
                OutlinedButton(onClick={filePicker.launch(arrayOf("application/octet-stream","*/*"))},
                    enabled=!fileBusy,modifier=Modifier.fillMaxWidth()){Text("Открыть бинарный CAN-контейнер")}
            }
            if(format==AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII){
                OutlinedButton(onClick={filePicker.launch(arrayOf("text/plain"))},
                    enabled=!fileBusy,modifier=Modifier.fillMaxWidth()){Text("Открыть TXT с записью Actros")}
            }
            if(fileBusy || fileMessage.isNotEmpty()){
                if(fileBusy)Text("Чтение файла…")
                if(fileMessage.isNotEmpty())Text(fileMessage)
            }
            if(route==AutocomRecordedRoute.TRUCK_PORT && format in listOf(AutocomRecordedFormat.UNKNOWN,
                AutocomRecordedFormat.J1939_CAPTURE,AutocomRecordedFormat.UDS_ISOTP)){
                Text("Для поиска протокола загрузите запись одной шины в формате candump или строки «мс CAN_ID байты».")
                key(route,format,input,fileBusy){
                    MiniTextImportButton("Загрузить запись CAN",TruckOfflineReview.MAX_INPUT,!fileBusy){loaded->
                        input=loaded;source="";result=null;fileMessage="";saved=false;saveMessage="";autoMessage="";autoKeys=emptyList()
                    }
                }
            }
            OutlinedTextField(input,{if(it.length<=TruckOfflineReview.MAX_INPUT){input=it;result=null;fileMessage="";saved=false;saveMessage="";autoMessage="";autoKeys=emptyList()}},
                label={Text("Запись")},enabled=!fileBusy,minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
            if(format==AutocomRecordedFormat.CDP_ACTROS_MP3_ASCII){
                Text("Для TXT нажмите «Разобрать». Для сравнения используйте только пары чтения из одного сеанса. Подробные ответы размещайте сразу после своего списка.")
            }else{
                var inspected by remember(kind,route,format,input){mutableStateOf<MiniCaptureInspectionResult?>(null)}
                OutlinedButton(onClick={
                    val selected=route
                    val raw=input
                    fileBusy=true
                    scope.launch {
                        try {
                            inspected=withContext(Dispatchers.Default){MiniCaptureInspection.inspect(kind,selected,raw)}
                        }finally{fileBusy=false}
                    }
                },enabled=input.isNotBlank()&&!fileBusy,modifier=Modifier.fillMaxWidth()){Text("Проверить протокол и адреса")}
                inspected?.let{check->
                    Text(if(check.valid)"Структура записи проверена" else "Запись не принята")
                    check.details.forEach{Text(it)}
                    if(check.candidates.isNotEmpty()){
                        Text("Возможные форматы — подтвердите по источнику записи:")
                        check.candidates.forEach{candidate->
                            val iso=candidate==AutocomRecordedFormat.UDS_ISOTP || candidate==AutocomRecordedFormat.CAN_WINDOW_UDS
                            val options=if(iso && check.responseIds.isNotEmpty())check.responseIds else listOf("")
                            options.forEach{id->
                                TextButton(enabled=!fileBusy,onClick={
                                    format=candidate;source=id;result=null;fileMessage="";saved=false;privateSaved=false
                                    saveMessage="";autoMessage="";autoKeys=emptyList()
                                }){Text(candidate.title+if(id.isEmpty())"" else " · CAN $id")}
                            }
                        }
                    }
                }
            }
            Button(onClick={
                val selectedRoute=route;val selectedFormat=format;val selectedOrigin=origin;val raw=input;val sa=source
                fileBusy=true;result=null;autoMessage="";autoKeys=emptyList();autoSaved=false
                scope.launch{
                    try{
                        val review=withContext(Dispatchers.Default){
                            if(selectedRoute==AutocomRecordedRoute.TRUCK_PORT &&
                                selectedFormat in listOf(AutocomRecordedFormat.J1939_CAPTURE,AutocomRecordedFormat.UDS_ISOTP)){
                                TruckProtocolEvidence.reviewText(selectedFormat,raw,sa)
                            }else AutocomRecordedRouter.review(kind,selectedRoute,selectedFormat,raw,sa)
                        }
                        val keys=MiniAutomaticGapJournal.keys(kind,selectedRoute,selectedFormat,selectedOrigin,review.outcome,review.researchHints)
                        val ok=withContext(Dispatchers.IO){keys.isEmpty()||MiniGapStore(context).saveBatch(keys)}
                        val observedAt=System.currentTimeMillis()
                        // DTC-only summaries are saved without a commercial license.
                        // Identity and arbitrary trace formats retain the existing explicit save.
                        val autoSummary=if(selectedFormat in setOf(AutocomRecordedFormat.J1939_DM1,AutocomRecordedFormat.J1939_DM2,
                            AutocomRecordedFormat.J1587,AutocomRecordedFormat.UDS,AutocomRecordedFormat.UDS_ISOTP,AutocomRecordedFormat.J1939_CAPTURE))
                            MiniReportHistory.fromResult(java.util.UUID.randomUUID().toString(),observedAt,kind,selectedRoute,selectedFormat,selectedOrigin,review) else null
                        val localSaved=withContext(Dispatchers.IO){autoSummary!=null&&store.save(autoSummary)}
                        historyRead=withContext(Dispatchers.IO){store.read()};historyPage=0
                        pendingSummary=autoSummary
                        result=review;resultTime=observedAt;privateSaved=false;saved=localSaved
                        saveMessage=if(autoSummary==null)"" else if(localSaved)"Сводка сохранена на телефоне автоматически" else "Не удалось сохранить сводку. Повторите сохранение; старые записи не удалены."
                        autoKeys=keys;autoSaved=ok;autoMessage=MiniAutomaticGapJournal.message(keys,ok)
                    }catch(e:CancellationException){throw e}
                    catch(_:Exception){autoMessage="Разбор или сохранение не выполнены. Повторите."}
                    finally{fileBusy=false}
                }
            },
                enabled=input.isNotBlank()&&!fileBusy,modifier=Modifier.fillMaxWidth()){Text("Разобрать")}
            if(autoMessage.isNotEmpty())Text(autoMessage)
            if(!autoSaved&&autoKeys.isNotEmpty())OutlinedButton(onClick={
                fileBusy=true;val keys=autoKeys
                scope.launch{try{autoSaved=withContext(Dispatchers.IO){MiniGapStore(context).saveBatch(keys)};autoMessage=MiniAutomaticGapJournal.message(keys,autoSaved)}finally{fileBusy=false}}
            },enabled=!fileBusy,modifier=Modifier.fillMaxWidth()){Text("Повторить сохранение журнала")}
            result?.let { r ->
                Text(when(r.outcome) {
                    AutocomRecordedOutcome.DECODED -> "Ответ разобран; исправность и источник не подтверждены"
                    AutocomRecordedOutcome.PARTIAL -> "Частичный результат"
                    AutocomRecordedOutcome.REJECTED -> "Запись отклонена"
                    AutocomRecordedOutcome.UNRECOGNIZED -> "Формат или ответ не определён"
                })
                val cards=remember(r,format,input,source){
                    if(r.outcome==AutocomRecordedOutcome.DECODED)MiniFaultPresentation.route(format,input,source) else emptyList()
                }
                MiniImportedFaultCards(cards,r.details,when(format){
                    AutocomRecordedFormat.J1939_DM1->TruckOfflineProtocol.DM1
                    AutocomRecordedFormat.J1939_DM2->TruckOfflineProtocol.DM2
                    AutocomRecordedFormat.UDS->TruckOfflineProtocol.UDS
                    else->null
                })
                OutlinedButton(onClick={
                    val summary=pendingSummary?.takeIf{it.createdAt==resultTime&&it.route==route&&it.format==format&&it.origin==origin}
                        ?: MiniReportHistory.fromResult(java.util.UUID.randomUUID().toString(),resultTime,kind,route,format,origin,r)
                    pendingSummary=summary;fileBusy=true
                    scope.launch{try{
                        val ok=withContext(Dispatchers.IO){store.save(summary)}
                        saved=ok;saveMessage=if(ok)"Сводка сохранена" else "Не удалось сохранить сводку; старые записи не удалены"
                        historyRead=withContext(Dispatchers.IO){store.read()};historyPage=0
                    }finally{fileBusy=false}}
                },enabled=!saved&&!fileBusy,modifier=Modifier.fillMaxWidth()) { Text("Сохранить сводку в общую историю") }
                if(saveMessage.isNotEmpty()) Text(saveMessage)
                if(canSaveToVehicleHistory) OutlinedButton(onClick={privateOpen=true},enabled=!privateSaved&&!fileBusy,
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Сохранить в личном кабинете TrakSOS")}
                if(privateSaved)Text("Отчёт сохранён в очередь личной истории; будет отправлен при наличии интернета.")
            }
            OutlinedButton(onClick={gapsOpen=true},enabled=!fileBusy,modifier=Modifier.fillMaxWidth()){Text("Журнал неизвестных ответов")}
            HorizontalDivider()
            OutlinedButton(onClick={historyOpen=!historyOpen},modifier=Modifier.fillMaxWidth()) {
                Text(if(historyFailed)"Общая история импорта · ошибка чтения" else if(historyRead==null)"Общая история импорта · загрузка" else "Общая история импорта ("+history.size+")")
            }
            if(historyOpen) {
                if(historyFailed){
                    Text("Не удалось прочитать историю. Старые записи сохранены; не очищайте их для восстановления.",color=MaterialTheme.colorScheme.error)
                    OutlinedButton(onClick={scope.launch{historyRead=withContext(Dispatchers.IO){store.read()}}},enabled=!fileBusy){Text("Повторить чтение")}
                }else if(historyRead==null)Text("Загрузка…")
                else if(history.isEmpty())Text("Сводок пока нет.")
                val page=historyPage.coerceIn(0,MiniReportHistory.lastPage(history.size))
                val size=MiniReportHistory.PAGE_SIZE
                history.drop(page*size).take(size).forEach { row ->
                    TextButton(onClick={expandedId=if(expandedId==row.id)null else row.id}) {
                        Text(row.vehicle.title+" · "+row.format.title+" · "+row.outcome.name)
                    }
                    if(expandedId==row.id) {
                        Text(java.text.DateFormat.getDateTimeInstance().format(java.util.Date(row.createdAt)))
                        Text(row.origin.title+" · "+row.route.title)
                        MiniImportedFaultCards(emptyList(),row.details)
                        if(row.truncated)Text("Сводка сокращена; полный исходный файл не сохранялся.")
                    }
                }
                if(history.size>size)Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                    TextButton(onClick={historyPage=page-1;expandedId=null},enabled=page>0){Text("Назад")}
                    Text("${page+1} / ${MiniReportHistory.lastPage(history.size)+1}")
                    TextButton(onClick={historyPage=page+1;expandedId=null},enabled=page<MiniReportHistory.lastPage(history.size)){Text("Далее")}
                }
                if(historyMessage.isNotEmpty())Text(historyMessage)
                OutlinedButton(onClick={clearHistoryConfirm=true},enabled=!fileBusy&&!historyFailed&&history.isNotEmpty(),
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Очистить общую историю импорта")}
            }
            Text("До ${MiniReportHistory.LIMIT} сводок на телефоне; новые записи не вытесняют старые. DTC-сводки сохраняются автоматически, другие — вручную. Не вводите персональные данные. Исходная запись целиком не сохраняется. Никаких запросов к VCI или ЭБУ.")
    }
    if(privateOpen && canSaveToVehicleHistory) result?.let { current ->
        MiniPrivateReportDialog(kind,route,format,origin,current,resultTime,vehicleLabel,
            onSaved={privateOpen=false;privateSaved=true},onClose={privateOpen=false},
            diagnosticEvidence=if(current.outcome==AutocomRecordedOutcome.DECODED)MiniImportedDmEvidence.parse(format,input,source) else null)
    }
    if(gapsOpen) MiniGapDialog(kind,route,format,origin,if(autoSaved)emptyList() else result?.researchHints.orEmpty()){gapsOpen=false}
    if(clearHistoryConfirm)AlertDialog(onDismissRequest={clearHistoryConfirm=false},title={Text("Очистить историю импорта?")},
        text={Text("Локальные сводки импорта будут удалены. Отдельно сохранённые файлы и отчёты кабинета не затрагиваются.")},
        confirmButton={TextButton(onClick={
            clearHistoryConfirm=false;fileBusy=true
            scope.launch{try{
                val ok=withContext(Dispatchers.IO){store.clear()}
                historyRead=withContext(Dispatchers.IO){store.read()}
                historyMessage=if(ok)"История очищена" else "Не удалось очистить историю"
                historyPage=0;expandedId=null
            }finally{fileBusy=false}}
        }){Text("Очистить")}},
        dismissButton={TextButton(onClick={clearHistoryConfirm=false}){Text("Отмена")}})
}
