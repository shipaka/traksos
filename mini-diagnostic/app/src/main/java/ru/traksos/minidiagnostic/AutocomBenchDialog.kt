package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun AutocomBenchDialog(onClose: () -> Unit) {
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    var snoopSummary by remember { mutableStateOf<CdpSnoopSummary?>(null) }
    var snoopStatus by remember { mutableStateOf("") }
    var snoopBusy by remember { mutableStateOf(false) }
    val snoopPicker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){ uri ->
        if(uri!=null && !snoopBusy){
            snoopBusy=true
            snoopSummary=null
            snoopStatus="Анализ файла…"
            scope.launch {
                try {
                    snoopSummary=withContext(Dispatchers.IO){
                        context.contentResolver.openInputStream(uri)?.use { CdpPhoneCaptureImport.review(it) }
                    }
                    snoopStatus=if(snoopSummary==null)"Не найден однозначный поддерживаемый HCI snoop H4. Если в ZIP два журнала, выберите нужный отдельный файл." else "Локальный разбор завершён."
                } catch(e:kotlinx.coroutines.CancellationException){throw e}
                  catch(_:Exception){snoopStatus="Не удалось прочитать файл."}
                finally { snoopBusy=false }
            }
        }
    }
    var fieldReport by remember { mutableStateOf<AutocomFieldJournalReview.Report?>(null) }
    var fieldStatus by remember { mutableStateOf("") }
    var fieldBusy by remember { mutableStateOf(false) }
    val fieldPicker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){ uri ->
        if(uri!=null && !fieldBusy){
            fieldBusy=true
            fieldReport=null
            fieldStatus="Проверка журнала…"
            scope.launch {
                try {
                    fieldReport=withContext(Dispatchers.IO){
                        context.contentResolver.openInputStream(uri)?.use { AutocomFieldJournalReview.review(it) }
                    }
                    fieldStatus=when {
                        fieldReport==null -> "Не удалось открыть журнал."
                        fieldReport?.limited==true -> "Неподдерживаемый формат или превышен лимит журнала."
                        else -> "Локальная проверка завершена."
                    }
                } catch(e:kotlinx.coroutines.CancellationException){throw e}
                  catch(_:Exception){fieldStatus="Не удалось прочитать журнал."}
                finally {fieldBusy=false}
            }
        }
    }
    var capture by remember { mutableStateOf("") }
    var timedOpen by remember { mutableStateOf(false) }
    var transport by remember { mutableStateOf(BenchCaptureTransport.UNKNOWN) }
    var review by remember { mutableStateOf<BenchCaptureReview?>(null) }
    var usbCapture by remember { mutableStateOf("") }
    var bluetoothCapture by remember { mutableStateOf("") }
    var comparison by remember { mutableStateOf<BenchComparison?>(null) }
    var importedUsb by remember { mutableStateOf<BenchCaptureReview?>(null) }
    var usbStatus by remember { mutableStateOf("") }
    var usbBusy by remember { mutableStateOf(false) }
    val usbPicker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
        if(uri!=null&&!usbBusy){
            usbBusy=true;importedUsb=null;comparison=null;usbCapture="";usbStatus=""
            scope.launch {
                try{
                    importedUsb=withContext(Dispatchers.IO){
                        context.contentResolver.openInputStream(uri)?.use{AutocomUsbMetadataImport.read(it)}
                    }
                    usbStatus=if(importedUsb==null)"Файл отклонён: нужен полный чистый фрагмент метаданных USB." else "Файл принят локально; наблюдений: "+importedUsb!!.observations.size
                }catch(e:kotlinx.coroutines.CancellationException){throw e}
                catch(_:Exception){usbStatus="Не удалось прочитать файл USB."}
                finally{usbBusy=false}
            }
        }
    }
    if(timedOpen) {
        AutocomTimedTraceDialog { timedOpen=false }
        return
    }
    AlertDialog(onDismissRequest=onClose,title={MiniConnectionDialogTitle("Записанный обмен Autocom")},
        text={
            Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
                verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Text("Только локальный разбор записанных строк. Никаких команд в адаптер. Для стендовой записи используйте отдельное питание без подключения к ЭБУ.")
                OutlinedButton(onClick={timedOpen=true},modifier=Modifier.fillMaxWidth()) { Text("Стендовая запись с временем") }
                OutlinedButton(onClick={snoopPicker.launch(arrayOf("*/*"))},enabled=!snoopBusy,modifier=Modifier.fillMaxWidth()){
                    Text("Открыть Bluetooth-журнал или ZIP Android")
                }
                if(snoopStatus.isNotEmpty()) Text(snoopStatus)
                snoopSummary?.let{ result ->
                    Text("Пакетов: "+result.packets+" · каналов RFCOMM: "+result.rfcommChannels+
                        " · кадров-кандидатов: "+result.records)
                    Text("Некорректных: "+result.invalid+" · пропущено: "+result.skipped)
                    if(result.incomplete) Text("Запись неполная или формат частично не поддерживается.")
                    Text("Только локальные счётчики; принадлежность канала Autocom не установлена. Никаких команд или отправки файла.")
                }
                OutlinedButton(onClick={fieldPicker.launch(arrayOf("text/plain","application/octet-stream"))},
                    enabled=!fieldBusy,modifier=Modifier.fillMaxWidth()) { Text("Проверить журнал TrakSOS") }
                if(fieldStatus.isNotEmpty()) Text(fieldStatus)
                fieldReport?.takeUnless{it.limited}?.let { result ->
                    Text("Полных обменов: "+result.sessions.size+" · отклонено: "+result.rejected+" · другие режимы: "+result.skipped)
                    for(failure in result.failures){
                        Text("Сеанс "+failure.ordinal+": "+failure.reason.label)
                    }
                    for(session in result.sessions){
                        val values=session.observations.associateBy{it.key}
                        val model=values[BenchMetaKey.DEVICE]?.value.orEmpty()
                        val firmware=values[BenchMetaKey.FIRMWARE]?.value.orEmpty()
                        Text("VCI: "+model+" · прошивка (кандидат): "+firmware)
                        if(session.mode=="metadata"){
                            Text("Серийный номер: "+if(values.containsKey(BenchMetaKey.SERIAL)) "ответ получен" else "нет ответа")
                            values[BenchMetaKey.VOLTAGE]?.value?.toIntOrNull()?.let { v ->
                                Text("Напряжение VCI (кандидат): "+(v/100)+"."+(v%100).toString().padStart(2,'0')+" В")
                            }
                        }
                    }
                    Text("Проверяется последовательность записанного обмена, а не подлинность файла. Это не чтение ЭБУ. Данные не отправляются.")
                }
                Text("Выберите btsnoop H4 или ZIP-отчёт Android с одним журналом Bluetooth. Анализ локальный. Поддерживаются только полные ACL-пакеты и RFCOMM без кредитного поля.")
                BenchCaptureTransport.entries.forEach { option ->
                    OutlinedButton(onClick={ transport=option; review=null },modifier=Modifier.fillMaxWidth()) {
                        val label=when(option) {
                            BenchCaptureTransport.USB -> "USB"
                            BenchCaptureTransport.BLUETOOTH -> "Bluetooth (со слов пользователя)"
                            BenchCaptureTransport.UNKNOWN -> "Источник неизвестен"
                        }
                        Text((if(transport==option) "✓ " else "")+label)
                    }
                }
                Text("Формат: одна строка TX или RX, пробел, затем кадр без завершающего CR. Не вставляйте VIN, персональные данные или полные автомобильные сеансы.")
                OutlinedTextField(value=capture,onValueChange={
                    if(it.length<=8192) { capture=it; review=null }
                },label={ Text("Запись обмена") },minLines=4,maxLines=8,modifier=Modifier.fillMaxWidth())
                Button(onClick={ review=AutocomBenchCapture.review(capture,transport) },
                    enabled=capture.isNotBlank(),modifier=Modifier.fillMaxWidth()) { Text("Разобрать") }
                if(review!=null) {
                    CdpTranscriptReview.review(capture)?.let { summary ->
                        Text("Кадров протокола: "+summary.frames+" · некорректных: "+summary.invalid)
                        if(summary.incomplete) Text("Запись неполная")
                        Text("Ответов состояния адаптера: "+(summary.counts[AutocomWireKind.ADAPTER_STATUS]?:0))
                        Text("Ответов параметров: "+(summary.counts[AutocomWireKind.PARAMETER_REPLY]?:0))
                        Text("Сообщений ошибок адаптера: "+(summary.counts[AutocomWireKind.ADAPTER_ERROR]?:0))
                        val psaAcks=CdpPsaAcknowledgementEvidence.review(capture)
                        if(psaAcks.isNotEmpty()){
                            Text("Сравнение с опубликованным USB-профилем PSA")
                            psaAcks.forEach{(kind,count)->Text(kind.label+" · "+count)}
                            Text("Совпадение отдельного ответа не подтверждает маршрут, прошивку или завершение сеанса. Другие ревизии могут отвечать иначе.")
                        }
                        if(summary.protocolNotes.isNotEmpty()) {
                            Text("Выбор грузового протокола по записи")
                            summary.protocolNotes.forEach{Text(it)}
                        }
                        for(c in summary.canConfigurations) {
                            Text("Наблюдаемая настройка: "+(if(c.extendedCandidate) "29 бит" else "11 бит")+
                                " / "+c.bitrateKbps+" кбит/с")
                            if(c.publishedObdExample) Text("Известный пример OBD, не подтверждение J1939.")
                        }
                        if(summary.contextualFindings.isNotEmpty()){
                            Text("Разбор запросов и ответов")
                            summary.contextualFindings.groupingBy{it.meaning}.eachCount().forEach{(meaning,count)->
                                Text(meaning.label+" · "+count)
                            }
                            summary.contextualFindings.map{it.detail}.filter{it.isNotBlank()}.distinct().take(12).forEach{Text(it)}
                            Text("Соседние кадры — только кандидаты связи запроса с ответом. Показания ЭБУ и отсутствие ошибок не подтверждены.")
                        }
                        Text("Настройки только распознаны в записи, не отправлены.")
                    }
                }
                HorizontalDivider()
                Text("Сверка USB и Bluetooth (один и тот же адаптер)")
                Text("Вставьте два отдельных фрагмента с метаданными. Совпадение не подтверждает подлинность и не разрешает чтение ЭБУ.")
                OutlinedButton(onClick={usbPicker.launch(arrayOf("text/plain","application/octet-stream"))},enabled=!usbBusy,modifier=Modifier.fillMaxWidth()){Text("Загрузить метаданные USB из файла")}
                if(usbStatus.isNotBlank())Text(usbStatus)
                if(importedUsb!=null)TextButton(onClick={importedUsb=null;usbStatus="";comparison=null}){Text("Сбросить импорт USB")}
                OutlinedTextField(value=usbCapture,onValueChange={
                    if(it.length<=8192) { usbCapture=it; importedUsb=null;usbStatus="";comparison=null }
                },enabled=!usbBusy&&importedUsb==null,label={ Text("Фрагмент USB") },minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(value=bluetoothCapture,onValueChange={
                    if(it.length<=8192) { bluetoothCapture=it; comparison=null }
                },label={ Text("Фрагмент Bluetooth") },minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
                OutlinedButton(onClick={
                    comparison=AutocomBenchComparison.compare(
                        importedUsb?:AutocomBenchCapture.review(usbCapture,BenchCaptureTransport.USB),
                        AutocomBenchCapture.review(bluetoothCapture,BenchCaptureTransport.BLUETOOTH))
                },enabled=!usbBusy&&(importedUsb!=null||usbCapture.isNotBlank())&&bluetoothCapture.isNotBlank(),modifier=Modifier.fillMaxWidth()) { Text("Сопоставить записи") }
                comparison?.let { compared ->
                    Text(when(compared.outcome) {
                        BenchComparisonOutcome.MATCHING_OBSERVATIONS -> "Метаданные совпадают; требуется стендовая проверка"
                        BenchComparisonOutcome.CONFLICT -> "Обнаружено расхождение"
                        BenchComparisonOutcome.INCOMPLETE -> "Недостаточно чистых данных"
                    })
                    compared.notes.forEach { Text(it) }
                    Text("Транспорт и происхождение записей указываются вручную; живой обмен не подтверждён.")
                }
                review?.let { result ->
                    Text("Наблюдений: "+result.observations.size+" · пропущено: "+result.ignored)
                    result.observations.forEach { observation ->
                        val label=when(observation.key) {
                            BenchMetaKey.DEVICE -> "Имя устройства"
                            BenchMetaKey.SERIAL -> "Серийный номер (кандидат)"
                            BenchMetaKey.FIRMWARE -> "Версия прошивки (кандидат)"
                            BenchMetaKey.VOLTAGE -> "Напряжение (сотые доли В)"
                        }
                        Text(label+": "+observation.value+(observation.prefix?.let { " · префикс $it" } ?: ""))
                    }
                    result.issues.forEach { Text("Замечание: "+it) }
                    Text("Результат не доказывает подлинность устройства, совместимость Bluetooth или возможность чтения ЭБУ. Данные не сохраняются после закрытия окна.")
                }
            }
        },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
