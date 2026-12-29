package ru.traksos.minidiagnostic

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import java.io.File

@Composable
internal fun PhoneDtcCatalog(onClose: () -> Unit) {
    var usb by remember { mutableStateOf(false) }
    val context = LocalContext.current.applicationContext
    val file = File(context.noBackupFilesDir, "systems-1219.csv")
    var index by remember { mutableStateOf<PhoneCatalogIndex?>(null) }
    var query by remember { mutableStateOf("") }
    var trucks by remember { mutableStateOf(true) }
    var message by remember { mutableStateOf("Открываем каталог…") }
    var loading by remember { mutableStateOf(true) }
    val referenceFile = File(context.noBackupFilesDir, "reference-1219.csv")
    val overview = remember { ParameterReference.summary() }
    var reference by remember { mutableStateOf<ParameterReference?>(null) }
    var showReference by remember { mutableStateOf(false) }
    var referenceMessage by remember { mutableStateOf("") }
    var referenceLoading by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()
    suspend fun read(uri: Uri?) {
        loading = true
        try {
            index = withContext(Dispatchers.IO) {
                if (uri == null) file.inputStream().use { PhoneCatalogIndex.load(it) }
                else {
                    val bytes = ByteArray(209548)
                    requireNotNull(context.contentResolver.openInputStream(uri)).use {
                        java.io.DataInputStream(it).readFully(bytes)
                        require(it.read() == -1)
                    }
                    val result = PhoneCatalogIndex.load(bytes.inputStream())
                    val tmp = File.createTempFile("dtc", ".tmp", context.noBackupFilesDir)
                    try {
                        tmp.writeBytes(bytes)
                        check(tmp.renameTo(file))
                    } finally { tmp.delete() }
                    result
                }
            }
            message = ""
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            message = if (uri == null) "Выберите systems.csv из комплекта Mini. Он сохранится на телефоне."
                else "Не удалось загрузить каталог. Нужен исходный systems.csv без изменений."
        } finally { loading = false }
    }
    LaunchedEffect(Unit) { read(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch { read(uri) }
    }
    suspend fun readReference(uri: Uri?) {
        referenceLoading = true
        try {
            reference = withContext(Dispatchers.IO) {
                val input = if (uri == null) {
                    if (!referenceFile.exists()) return@withContext null
                    referenceFile.inputStream()
                } else requireNotNull(context.contentResolver.openInputStream(uri))
                val bytes = ByteArray(ParameterReference.SIZE)
                input.use {
                    java.io.DataInputStream(it).readFully(bytes)
                    require(it.read() == -1)
                }
                val result = ParameterReference.load(bytes)
                if (uri != null) {
                    val temp = File.createTempFile("ref", ".tmp", context.noBackupFilesDir)
                    try {
                        temp.writeBytes(bytes)
                        check(temp.renameTo(referenceFile))
                    } finally { temp.delete() }
                }
                result
            }
            referenceMessage = ""
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            referenceMessage = "Импорт не удался. Выберите исходный reference.csv из комплекта Mini."
        } finally {
            referenceLoading = false
        }
    }
    LaunchedEffect(referenceFile) { readReference(null) }
    val referencePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) scope.launch { readReference(uri) }
    }
    var calcOpen by remember { mutableStateOf(false) }
    var selectedField by remember { mutableStateOf(BrandParameterCalc.examples.keys.first()) }
    var rawBytes by remember { mutableStateOf("") }
    var decoded by remember { mutableStateOf(emptyList<String>()) }
    var readingLog by remember { mutableStateOf(false) }
    val logPicker=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){ uri ->
        if(uri!=null) scope.launch {
            readingLog=true
            try {
                decoded=withContext(Dispatchers.IO){
                    requireNotNull(context.contentResolver.openInputStream(uri)).use { BrandLogReader.read(it) }
                }
            } catch(e: CancellationException){ throw e }
            catch(e: Exception){ decoded=listOf("Не удалось открыть журнал. Проверьте доступ и размер до 4 МиБ.") }
            finally { readingLog=false }
        }
    }
    if (calcOpen && decoded.isNotEmpty()){
        AlertDialog(onDismissRequest={decoded=emptyList()},title={Text("Данные из журнала")},
            text={LazyColumn(verticalArrangement=Arrangement.spacedBy(10.dp)){
                item { Text("Сгруппировано по ID и данным. Первые 500 сочетаний. Для Mercedes единицы неизвестны. Для Scania требуется совместимый CAN Interface 03:05.") }
                items(decoded){ line -> Text(line); HorizontalDivider() }
            }},
            confirmButton={TextButton(onClick={decoded=emptyList()}){Text("Назад")}})
        return
    }
    if (calcOpen) {
        val calcList=androidx.compose.foundation.lazy.rememberLazyListState()
        LaunchedEffect(selectedField){calcList.scrollToItem(0)}
        AlertDialog(onDismissRequest={calcOpen=false}, title={Text("Разбор параметров")},
            text={LazyColumn(state=calcList,verticalArrangement=Arrangement.spacedBy(8.dp)){
                item {
                    Text("Офлайн · без опроса автомобиля")
                    TextButton(enabled=!readingLog,onClick={logPicker.launch(arrayOf("*/*"))}){
                        Text(if(readingLog) "Читаю…" else "Разобрать журнал с телефона")
                    }
                    Text("Actros MP3 · samples.csv, Mini-MP3-280.csv или Scania · candump ID#HEX, до 4 МиБ.",style=MaterialTheme.typography.bodySmall)
                    Text(selectedField, style=MaterialTheme.typography.titleMedium)
                    val scania=selectedField.startsWith("EMS")
                    Text(if(scania) "Scania EMS S8 · CAN Interface 03:05. Введите 8 байтов без CAN ID. Пример учебный. Применимость к тягачу не проверена."
                        else "Actros MP3 2013 · только поле данных ответа без заголовка и эха. Пример из записи.")
                    OutlinedTextField(rawBytes,{rawBytes=it.take(100)},label={Text("Данные HEX")},singleLine=true)
                    TextButton(onClick={rawBytes=BrandParameterCalc.examples.getValue(selectedField)}){Text(if(scania) "Учебный пример" else "Пример из записи")}
                    Text(BrandParameterCalc.decode(selectedField,rawBytes))
                    Text("Выберите блок и группу",style=MaterialTheme.typography.titleSmall)
                }
                items(BrandParameterCalc.examples.keys.toList()){ key ->
                    TextButton(onClick={selectedField=key;rawBytes=""}) { Text(key) }
                }
            }},
            confirmButton={TextButton(onClick={calcOpen=false}){Text("Назад")}})
        return
    }
    var trailer by remember { mutableStateOf(false) }
    var math by remember { mutableStateOf(false) }
    var mp3 by remember { mutableStateOf(false) }
    var detailed by remember { mutableStateOf(false) }
    val results = remember(index, query, trucks, mp3, showReference, reference, detailed, trailer, math) {
        if (trailer) TrailerCodeReference.search(query) else
        if (math) OemReferenceMath.lookup(query.ifBlank { "calc=help" }.trim().lowercase(java.util.Locale.ROOT).split(Regex("\\s+")).toTypedArray()) else
        if (mp3 && detailed) Mp3ParameterEvidence.details(query) else
        if (showReference) (reference ?: overview).search(query) else
        if(mp3) Mp3ParameterEvidence.search(query) else index?.find(query, trucks).orEmpty()
    }
    var localCodes by remember { mutableStateOf(false) }
    if (localCodes) {
        MiniTechBaseDtcScreen { localCodes=false }
        return
    }
    if (usb) {
        UsbArchiveView { usb = false }
        return
    }
    AlertDialog(onDismissRequest = onClose, title = { Text("Каталог блоков") },
        text = {
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 480.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    TextButton(onClick={localCodes=true}) { Text("Ошибки J1939 и Scania · офлайн") }
                    TextButton(onClick={calcOpen=true}) { Text("Параметры Mercedes и Scania") }
                    Text("Справочник работает без сети. Выбор строки не отправляет команд в автомобиль.")
                    if (!mp3 && !showReference && !math && !trailer)
                        TextButton(onClick = { usb = true }) { Text("Журналы Bluetooth и USBPcap") }
                    if (!mp3 && !showReference && !math) TextButton(onClick = { trailer = !trailer; query = "" }) {
                        Text(if (trailer) "К каталогу" else "Прицепы · коды Knorr и Haldex")
                    }
                    if (!mp3 && !showReference && !trailer) TextButton(onClick = { math = !math; query = "" }) {
                        Text(if (math) "К каталогу" else "Расчёты по замерам Autocom")
                    }
                    if (trailer) Text("Введите обозначение системы и код с дисплея или число вспышек по группам. CN обозначает совместимость, а не ошибку.")
                    if (math) Text("Введите calc= и название расчёта, затем значения через пробел. Очистите поле для списка.")
                    if (!mp3 && !trailer && !math) TextButton(onClick = { showReference = !showReference; query = "" }) {
                        Text(if (showReference) "Вернуться к каталогу" else "Темы диагностики по маркам")
                    }
                    if (showReference) {
                        Text(if (reference == null)
                            "Сводка по 849 материалам. Числа показывают, в скольких материалах встречается тема. Для поиска по системам загрузите reference.csv."
                            else "Указатель справки. Темы и единицы относятся ко всему материалу. Поддержка конкретного блока требует проверки.")
                        if (referenceMessage.isNotEmpty()) Text(referenceMessage)
                    }
                    if (!showReference && !trailer && !math) TextButton(onClick = { mp3 = !mp3; detailed = false; query = "" }) {
                        Text(if(mp3) "Вернуться к каталогу" else "Actros MP3 · параметры из записи")
                    }
                    if (mp3) TextButton(onClick = { detailed = !detailed; query = "" }) {
                        Text(if (detailed) "К сводке блоков" else "Сравнить группы по машинам")
                    }
                    if (mp3 && detailed) Text("Actros MP3 2013 · архив USB без F1xx. Время дано по медиане. Интервал между запросами и время до конца ответа измерены на ноутбуке. Поиск по группе или слову «изменение».")
                    else if(mp3) Text("Actros MP3 2013 · архив двух машин. После длины в байтах указаны ответы первой / второй машины. F1xx выделены отдельно. Опроса машины нет.")
                    else if (!showReference && !math && !trailer && message.isNotEmpty()) Text(message)
                    if (trailer || math || showReference || mp3 || index != null) {
                        OutlinedTextField(query, { query = it.take(160) }, singleLine = true,
                            label = { Text(if(trailer) "Система и код" else if(math) "Расчёт" else if(showReference) "Марка или тема" else if(mp3) "Блок или параметр" else "ID, раздел, протокол") }, placeholder = { Text(if(trailer) "MODAL 01" else if(math) "calc=traxon 19" else if(showReference) "Scania давление" else if(mp3) "BS 1D04" else "Скания 500 EMS") })
                        if (!mp3 && !showReference && !trailer && !math) TextButton(onClick = { trucks = !trucks }) {
                            Text(if (trucks) "Грузовые · показать все" else "Все · только грузовые")
                        }
                        if (!mp3 && !showReference && !trailer && !math) {
                            Text("Грузовые · попробуйте sec=111 id=96 sim=1. Для ручного выбора введите proto= и полное имя. Поиск mid=150 проверяет только имя. Текст, MID, скорость и SPN не сужают расчёт общих параметров при id=. Скорость · 250, 500 или ? для неизвестной. Подключение по этим данным не подтверждено.")
                        }
                        Text((if (trailer || math || mp3 || showReference) "Найдено " else "Профилей ") + results.size)
                    }
                }
                items(results) { row ->
                    Text(row, style = MaterialTheme.typography.bodyMedium)
                    HorizontalDivider()
                }
            }
        },
        dismissButton = {
            if (showReference) TextButton(enabled = !referenceLoading, onClick = { referencePicker.launch(arrayOf("*/*")) }) { Text("Импорт справки") }
            else if (!trailer && !math) TextButton(enabled = !loading, onClick = { picker.launch(arrayOf("*/*")) }) { Text("Импорт CSV") } },
        confirmButton = { TextButton(onClick = onClose) { Text("Закрыть") } })
}

@Composable
private fun UsbArchiveView(back:()->Unit) {
    val context=LocalContext.current.applicationContext
    val scope=rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var baseline by remember { mutableStateOf<UsbParameterArchive.Result?>(null) }
    var statusView by remember { mutableStateOf(false) }
    var faults by remember { mutableStateOf(false) }
    var timeline by remember { mutableStateOf(false) }
    var compareNext by remember { mutableStateOf(false) }
    var report by remember { mutableStateOf<UsbParameterArchive.Result?>(null) }
    var error by remember { mutableStateOf(false) }
    val open=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri!=null && !busy) {
            busy=true
            error=false
            query=""
            val previous=if (compareNext) report else null
            scope.launch {
                try {
                    val parsed=withContext(Dispatchers.IO) {
                        requireNotNull(context.contentResolver.openInputStream(uri)).use {
                            UsbParameterArchive.parse(it) { ensureActive() }
                        }
                    }
                    statusView=false
                    faults=false
                    timeline=false
                    baseline=previous
                    report=parsed
                } catch (e:CancellationException) { throw e }
                catch (_:Exception) { error=true }
                finally { busy=false }
            }
        }
    }
    val combined=remember(baseline,report,timeline,faults,statusView) {
        val a=baseline
        val b=report
        if (statusView) {
            if (a==null) b?.statuses.orEmpty() else a.statuses.map { "A · $it" } + b?.statuses.orEmpty().map { "B · $it" }
        } else if (faults) {
            if (a==null) b?.faults.orEmpty() else a.faults.map { "A · $it" } + b?.faults.orEmpty().map { "B · $it" }
        } else if (timeline) {
            if (a==null) b?.sessions.orEmpty() else
                a.sessions.map { "A · $it" } + b?.sessions.orEmpty().map { "B · $it" }
        } else if (a!=null && b!=null) UsbParameterArchive.compare(a,b) else b?.rows.orEmpty()
    }
    val rows=remember(combined,query) {
        val terms=query.trim().split(Regex("\\s+"))
        combined.filter { row -> terms.all { row.contains(it,true) } }
    }
    AlertDialog(onDismissRequest=back,title={ Text("Журналы Bluetooth и USBPcap") },
        text={
            LazyColumn(Modifier.fillMaxWidth().heightIn(max=480.dp),verticalArrangement=Arrangement.spacedBy(10.dp)) {
                item {
                    Text("Журнал Mini TXT v1 или классический USBPcap до 64 МиБ. Только чтение файла. Отчёт удаляется при выходе.")
                    Text("В USB-записи Mini сопоставит обмен с профилями Scania, Actros, Knorr, MAN TGX, Volvo и Renault Trucks. Совпадение не подтверждает комплектацию. Байты считаются с 1 после эха.")
                    if (busy) LinearProgressIndicator()
                    if (error) Text("Файл не принят. Предыдущий отчёт сохранён до выхода. Нужен текстовый журнал Mini v1 или полный USBPcap LE. ZIP сначала распакуйте.")
                    if (!busy) report?.let {
                        Text((if (baseline==null) "" else "B · ")+it.source)
                        baseline?.let { a ->
                            Text("A · "+a.source)
                            Text("A · ответов "+a.answers+" · без принятой пары "+a.rejected)
                            Text("Сравнение A и B · только известные форматы MP3 21 03/07 и 22 1Dxx/1E04. Разность сырых U16 LE показана только для постоянных полей без FFFF.")
                            TextButton(onClick={ report=a; baseline=null; statusView=false; faults=false; timeline=false; query="" }) { Text("Вернуться к A") }
                        }
                        if (baseline==null && (it.samples.isNotEmpty() || it.faults.isNotEmpty() || it.sessions.isNotEmpty() || it.statuses.isNotEmpty()))
                            TextButton(onClick={ compareNext=true; open.launch(arrayOf("*/*")) }) { Text("Сравнить с другой записью") }
                        Text((if (baseline!=null) "B · " else "")+"Ответов 21/22 с эхом · "+it.answers+" · без принятой пары · "+it.rejected)
                        if (it.statuses.isNotEmpty() || baseline?.statuses?.isNotEmpty()==true) {
                            TextButton(onClick={ statusView=!statusView; faults=false; timeline=false; query="" }) {
                                Text(if (statusView) "К параметрам" else "Питание и серии параметров")
                            }
                            if (statusView) Text("Питание по данным Autocom. Флаг занятости не подтверждает связь с ЭБУ. Серия — одинаковые запросы 22 1D сразу после ответа *203. Паузы измерены между началами сообщений в журнале.")
                        }
                        if (it.faults.isNotEmpty() || baseline?.faults?.isNotEmpty()==true) {
                            TextButton(onClick={ faults=!faults; statusView=false; timeline=false; query="" }) {
                                Text(if (faults) "К параметрам" else "Списки ошибок и подробности")
                            }
                            if (faults) Text("USB · списки Scania и Actros, записи Knorr и ответы UDS по совпавшим адресам Volvo и Renault. Список из файла относится только к моменту записи. В Bluetooth проверяются все этапы отдельного опроса. Исчезновение кода не подтверждает ремонт.")
                        }
                        if (it.sessions.isNotEmpty() || baseline?.sessions?.isNotEmpty()==true) {
                            TextButton(onClick={ timeline=!timeline; statusView=false; faults=false; query="" }) {
                                Text(if (timeline) "Вернуться к параметрам" else "Открытия и отказы адаптера")
                            }
                            if (timeline) Text("Время от начала запроса до начала ответа по журналу. *2 подтверждает открытие со стороны адаптера. Ответ блока устанавливается отдельно. Отказ *! не указывает причину.")
                        }
                        if (!statusView && !timeline && !faults && it.answers==0 && baseline==null)
                            Text(if(it.faults.isNotEmpty()) "Параметров 21/22 нет. Откройте «Списки ошибок и подробности»." else "Подходящих пар не найдено. Это не результат чтения ошибок.")
                        else {
                            OutlinedTextField(query,{ q -> query=q.take(80) },singleLine=true,
                                label={ Text("Блок или группа") },placeholder={ Text("A4 1D04") })
                            Text((if (timeline || faults || statusView) "Строк · " else "Групп · ")+rows.size)
                        }
                    }
                }
                items(rows) { row ->
                    Text(row,style=MaterialTheme.typography.bodyMedium)
                    HorizontalDivider()
                }
            }
        },
        dismissButton={ TextButton(onClick=back) { Text("Назад") } },
        confirmButton={ TextButton(enabled=!busy,onClick={compareNext=false; open.launch(arrayOf("*/*"))}) { Text(if (baseline==null) "Открыть файл" else "Новая запись A") } })
}
