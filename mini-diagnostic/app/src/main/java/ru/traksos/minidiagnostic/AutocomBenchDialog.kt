package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
fun AutocomBenchDialog(liveMetadata:BenchCaptureReview?=null,onClose: () -> Unit) {
    var capture by remember { mutableStateOf("") }
    var timedOpen by remember { mutableStateOf(false) }
    var transport by remember { mutableStateOf(BenchCaptureTransport.UNKNOWN) }
    var review by remember { mutableStateOf<BenchCaptureReview?>(null) }
    var usbCapture by remember { mutableStateOf("") }
    var importedUsb by remember { mutableStateOf<BenchCaptureReview?>(null) }
    var importStatus by remember { mutableStateOf("") }
    var importing by remember { mutableStateOf(false) }
    var comparison by remember(liveMetadata,importedUsb) { mutableStateOf<BenchComparison?>(null) }
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
        if(uri!=null&&!importing){
            importing=true
            importedUsb=null
            usbCapture=""
            comparison=null
            importStatus=""
            scope.launch {
                try{
                    val r=withContext(Dispatchers.IO){
                        context.contentResolver.openInputStream(uri)?.use(AutocomUsbMetadataImport::read)
                    }
                    importedUsb=r
                    importStatus=if(r==null)"Файл отклонён: нужен отдельный чистый журнал метаданных USB" else "Импортировано наблюдений: "+r.observations.size+". Серийный номер не отображается."
                }catch(e:kotlinx.coroutines.CancellationException){throw e}
                catch(_:Exception){importStatus="Не удалось открыть файл"}
                finally{importing=false}
            }
        }
    }
    var bluetoothCapture by remember { mutableStateOf("") }
    var useLive by remember(liveMetadata){mutableStateOf(liveMetadata!=null)}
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
                HorizontalDivider()
                Text("Сверка USB и Bluetooth (один и тот же адаптер)")
                Text("Вставьте два отдельных фрагмента с метаданными. Совпадение не подтверждает подлинность и не разрешает чтение ЭБУ.")
                if(liveMetadata==null) OutlinedButton(onClick={picker.launch(arrayOf("text/plain","application/octet-stream"))},enabled=!importing,modifier=Modifier.fillMaxWidth()){Text("Открыть файл метаданных USB")}
                else Text("Для сверки файла с живой проверкой загрузите USB на главном экране до запуска Bluetooth. Выбор файла сбрасывает предыдущую проверку.")
                if(importing)LinearProgressIndicator(modifier=Modifier.fillMaxWidth())
                if(importStatus.isNotBlank())Text(importStatus)
                if(importedUsb!=null)TextButton(onClick={importedUsb=null;comparison=null;importStatus=""}){Text("Удалить импорт из памяти")}
                if(importedUsb==null) OutlinedTextField(value=usbCapture,onValueChange={
                    if(it.length<=8192) { usbCapture=it; comparison=null }
                },label={ Text("Фрагмент USB") },minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
                if(liveMetadata!=null) {
                    Row {
                        Checkbox(checked=useLive,onCheckedChange={useLive=it;comparison=null})
                        Text("Использовать результат последней полной Bluetooth-проверки")
                    }
                    if(useLive)Text("Данные адаптера находятся только в памяти. Серийный номер в результате сверки не выводится.")
                }
                if(!useLive) OutlinedTextField(value=bluetoothCapture,onValueChange={
                    if(it.length<=8192) { bluetoothCapture=it; comparison=null }
                },label={ Text("Фрагмент Bluetooth") },minLines=2,maxLines=5,modifier=Modifier.fillMaxWidth())
                OutlinedButton(onClick={
                    comparison=AutocomBenchComparison.compare(
                        importedUsb ?: AutocomBenchCapture.review(usbCapture,BenchCaptureTransport.USB),
                        if(useLive) liveMetadata ?: AutocomBenchCapture.review("",BenchCaptureTransport.BLUETOOTH)
                        else AutocomBenchCapture.review(bluetoothCapture,BenchCaptureTransport.BLUETOOTH))
                },enabled=!importing && (importedUsb!=null || usbCapture.isNotBlank()) && (if(useLive)liveMetadata!=null else bluetoothCapture.isNotBlank()),modifier=Modifier.fillMaxWidth()) { Text("Сопоставить записи") }
                comparison?.let { compared ->
                    Text(when(compared.outcome) {
                        BenchComparisonOutcome.MATCHING_OBSERVATIONS -> "Метаданные совпадают; требуется стендовая проверка"
                        BenchComparisonOutcome.CONFLICT -> "Обнаружено расхождение"
                        BenchComparisonOutcome.INCOMPLETE -> "Недостаточно чистых данных"
                    })
                    compared.notes.forEach { Text(it) }
                    Text(if(useLive) "Bluetooth получен в текущей стендовой проверке; источник USB указан вручную. Связь с ЭБУ не подтверждена." else "Транспорт и происхождение записей указываются вручную; живой обмен не подтверждён.")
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
                        Text(label+": "+(if(observation.key==BenchMetaKey.SERIAL)"скрыт" else observation.value)+(observation.prefix?.let { " · префикс $it" } ?: ""))
                    }
                    result.issues.forEach { Text("Замечание: "+it) }
                    Text("Результат не доказывает подлинность устройства, совместимость Bluetooth или возможность чтения ЭБУ. Данные не сохраняются после закрытия окна.")
                }
            }
        },confirmButton={TextButton(onClick=onClose){Text("Закрыть")}})
}
