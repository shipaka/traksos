package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun AutocomBenchDialog(onClose: () -> Unit) {
    var capture by remember { mutableStateOf("") }
    var timedOpen by remember { mutableStateOf(false) }
    var transport by remember { mutableStateOf(BenchCaptureTransport.UNKNOWN) }
    var review by remember { mutableStateOf<BenchCaptureReview?>(null) }
    var usbCapture by remember { mutableStateOf("") }
    var bluetoothCapture by remember { mutableStateOf("") }
    var comparison by remember { mutableStateOf<BenchComparison?>(null) }
    if(timedOpen) {
        AutocomTimedTraceDialog { timedOpen=false }
        return
    }
    AlertDialog(onDismissRequest=onClose,title={ Text("Записанный обмен Autocom") },
        text={
            Column(Modifier.heightIn(max=530.dp).verticalScroll(rememberScrollState()),
                verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Text("Только локальный разбор записанных строк. Никаких команд в адаптер. Для стендовой записи используйте отдельное питание без подключения к ЭБУ.")
                OutlinedButton(onClick={timedOpen=true},modifier=Modifier.fillMaxWidth()) { Text("Стендовая запись с временем") }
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
                        for(c in summary.canConfigurations) {
                            Text("Наблюдаемая настройка: "+(if(c.extendedCandidate) "29 бит" else "11 бит")+
                                " / "+c.bitrateKbps+" кбит/с")
                            if(c.publishedObdExample) Text("Известный пример OBD, не подтверждение J1939.")
                        }
                        Text("Настройки только распознаны в записи, не отправлены.")
                    }
                }
                HorizontalDivider()
                Text("Сверка USB и Bluetooth (один и тот же адаптер)")
                Text("Вставьте два отдельных фрагмента с метаданными. Совпадение не подтверждает подлинность и не разрешает чтение ЭБУ.")
                OutlinedTextField(value=usbCapture,onValueChange={
                    if(it.length<=8192) { usbCapture=it; comparison=null }
                },label={ Text("Фрагмент USB") },minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(value=bluetoothCapture,onValueChange={
                    if(it.length<=8192) { bluetoothCapture=it; comparison=null }
                },label={ Text("Фрагмент Bluetooth") },minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
                OutlinedButton(onClick={
                    comparison=AutocomBenchComparison.compare(
                        AutocomBenchCapture.review(usbCapture,BenchCaptureTransport.USB),
                        AutocomBenchCapture.review(bluetoothCapture,BenchCaptureTransport.BLUETOOTH))
                },enabled=usbCapture.isNotBlank() && bluetoothCapture.isNotBlank(),modifier=Modifier.fillMaxWidth()) { Text("Сопоставить записи") }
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
