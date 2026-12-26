package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context

// Explicit SPN/FMI values reported by a separate diagnostic tool. No inference
// from arbitrary numbers or manufacturer-specific fault codes, no vehicle I/O.
data class ImportedEngineDtc(val spn: Int, val fmi: Int)
data class ImportedEngineReport(val codes: List<ImportedEngineDtc>, val rejectedLines: Int)
object KamazEngineReport {
    private val pair = Regex("""(?i)^\s*SPN\s*[:=]?\s*([0-9]{1,6})\s*[,;/]?\s+FMI\s*[:=]?\s*([0-9]{1,2})\s*$""")
    fun parse(input: String): ImportedEngineReport {
        if (input.length > 16384) return ImportedEngineReport(emptyList(), 1)
        val rows = input.lineSequence().filter { it.isNotBlank() }.toList()
        if (rows.size > 256) return ImportedEngineReport(emptyList(), rows.size)
        val codes = linkedSetOf<ImportedEngineDtc>()
        var rejected = 0
        for (row in rows) {
            val m = pair.matchEntire(row)
            val spn = m?.groupValues?.get(1)?.toIntOrNull()
            val fmi = m?.groupValues?.get(2)?.toIntOrNull()
            if (spn == null || fmi == null || spn !in 0..524287 || fmi !in 0..31) rejected++
            else codes.add(ImportedEngineDtc(spn, fmi))
        }
        return ImportedEngineReport(codes.toList(), rejected)
    }
    fun describe(code: ImportedEngineDtc): String {
        val help = MiniFaultPresentation.j1939(code.spn, code.fmi, TruckSystem.ENGINE)
        return help.code + "\n" + help.title + "\n" + help.meaning +
            // Explicitly preserve OEM source scope in the manual import AND copied report.
            (help.source?.let { "\n" + it } ?: "")
    }
}

@Composable
fun KamazEngineReadDialog(onRawCapture: () -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    var input by remember { mutableStateOf("") }
    var report by remember { mutableStateOf<ImportedEngineReport?>(null) }
    var copied by remember { mutableStateOf(false) }
    var m240Confirmed by remember { mutableStateOf(false) }
    var edc7Confirmed by remember { mutableStateOf(false) }
    var m240Unknown by remember { mutableStateOf(false) }
    var comparing by remember { mutableStateOf(false) }
    if(comparing){
        KamazReferenceCompareDialog(input){comparing=false}
        return
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("КамАЗ · ошибки двигателя") },
        text = {
            Column(Modifier.heightIn(max = 470.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Чтение через штатный Autocom на ПК: выберите КамАЗ, точный двигатель и функцию чтения ошибок. Перенесите только значения SPN/FMI. Прямой обмен Android с ЭБУ пока не подтверждён.")
                Text("Формат ввода: одна пара на строку, например SPN 100 FMI 1. Это пример, не результат диагностики.")
                OutlinedTextField(input, {
                    if (it.length <= 16384) { input = it; report = null; copied = false }
                }, label = { Text("Коды из отчёта Autocom") }, minLines = 3, maxLines = 6,
                    modifier = Modifier.fillMaxWidth())
                MiniTextImportButton("Загрузить файл SPN/FMI", 16384){
                    input=it;report=null;copied=false
                }
                Button(onClick = { report = KamazEngineReport.parse(input); copied = false },
                    enabled = input.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text("Расшифровать ошибки") }
                Row {
                    Checkbox(checked = m240Confirmed, onCheckedChange = { m240Confirmed = it; if(it){edc7Confirmed=false;m240Unknown=false}; copied = false })
                    Text("Сверена версия М240 AEC 07.05.119 (11.04.2018). Показать справочные соответствия.")
                }
                Row {
                    Checkbox(checked=edc7Confirmed,onCheckedChange={edc7Confirmed=it;if(it){m240Confirmed=false;m240Unknown=false};copied=false})
                    Text("Сверена версия Bosch EDC7UC31 P702V141.")
                }
                Row {
                    Checkbox(checked=m240Unknown,onCheckedChange={m240Unknown=it;if(it){m240Confirmed=false;edc7Confirmed=false};copied=false})
                    Text("М240, редакция неизвестна — сравнить справочники.")
                }
                report?.let { result ->
                    Text("Импортировано кодов: " + result.codes.size + "; непринятых строк: " + result.rejectedLines)
                    if (result.codes.isEmpty()) Text("Нет распознанных кодов. Состояние ЭБУ неизвестно.")
                    val output = "Ручной импорт. Статус активности и источник не подтверждены.\n" +
                        result.codes.joinToString("\n\n") { code ->
                            val exact=if(m240Confirmed)KamazM240Reference.lookup(code.spn,code.fmi) else null
                            val edc=if(edc7Confirmed)KamazEdc7P702Reference.lookup(code.spn,code.fmi) else null
                            val compare=if(m240Unknown)KamazM240SourceComparison.format(code.spn,code.fmi) else null
                            if(compare!=null) "SPN "+code.spn+" / FMI "+code.fmi+"\n"+compare
                            else if(edc!=null) "SPN "+code.spn+" / FMI "+code.fmi+"\nEDC7: "+KamazEdc7P702Reference.format(edc)
                            else if(exact!=null) "SPN "+code.spn+" / FMI "+code.fmi+"\nМ240: "+KamazM240Reference.format(exact)
                            else KamazEngineReport.describe(code)+"\n"+
                                MiniFaultPresentation.j1939(code.spn,code.fmi,TruckSystem.ENGINE).next+
                                if(m240Confirmed)"\nМ240: нет проверенного соответствия в текущей выборке" else if(edc7Confirmed)"\nEDC7: нет проверенного соответствия в текущей выборке" else if(m240Unknown)"\nМ240: нет проверенного сравнения редакций для этой пары." else ""
                        } +
                        "\nНепринятых строк: " + result.rejectedLines
                    if(m240Unknown && result.codes.any{KamazM240SourceComparison.hasConflict(it.spn,it.fmi)})
                        Text("Неоднозначная расшифровка: проверьте редакцию и исходный P-код.",color=MaterialTheme.colorScheme.error)
                    SelectionContainer { Text(output) }
                    if (result.codes.isNotEmpty()) OutlinedButton(onClick = {
                        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        if (clipboard != null) {
                            clipboard.setPrimaryClip(ClipData.newPlainText("TrakSOS КамАЗ", output)); copied = true
                        }
                    }, modifier = Modifier.fillMaxWidth()) { Text(if (copied) "Скопировано" else "Скопировать результат") }
                }
                HorizontalDivider()
                OutlinedButton(onClick={comparing=true},modifier=Modifier.fillMaxWidth()){Text("Сравнить со снимком CAN")}
                OutlinedButton(onClick = onRawCapture, modifier = Modifier.fillMaxWidth()) { Text("Импорт J1939 DM1/DM2, CAN или UDS") }
                Text("Расшифровка стандартных полей не заменяет заводскую диагностику. Не вводите VIN и персональные данные.")
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("Закрыть") } }
    )
}


@Composable
private fun KamazReferenceCompareDialog(referenceText: String, onClose: () -> Unit) {
    var reference by remember { mutableStateOf(referenceText) }
    var empty by remember { mutableStateOf(false) }
    var sameScope by remember { mutableStateOf(false) }
    var capture by remember { mutableStateOf("") }
    var source by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf(TruckDmKind.ACTIVE) }
    var result by remember { mutableStateOf<KamazCompareResult?>(null) }
    AlertDialog(onDismissRequest = onClose, title = { Text("КамАЗ · сравнение записей") },
        text = {
            Column(Modifier.heightIn(max = 470.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Только записи одного сопоставимого сеанса. Адрес ЭБУ и тип ошибок должны быть известны из исходных данных; приложение их не угадывает.")
                OutlinedTextField(reference, { if(it.length <= 16384) { reference = it; result = null; sameScope=false } },
                    enabled = !empty, label = { Text("SPN/FMI из штатного прибора") },
                    minLines = 2, maxLines = 4, modifier = Modifier.fillMaxWidth())
                MiniTextImportButton("Загрузить эталонный список", 16384, enabled = !empty) { reference = it; result = null; sameScope=false }
                Row { Checkbox(checked = empty, onCheckedChange = { empty = it; result = null; sameScope=false })
                    Text("Штатный прибор явно показал отсутствие кодов выбранного типа") }
                OutlinedTextField(source, { if(it.length <= 3) { source = it; result = null; sameScope=false } },
                    label = { Text("Адрес SA (0–253)") }, singleLine = true)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TruckDmKind.entries.forEach { option ->
                        FilterChip(selected = kind == option, onClick = { kind = option; result = null; sameScope=false },
                            label = { Text(if(option == TruckDmKind.ACTIVE) "DM1" else "DM2") })
                    }
                }
                OutlinedTextField(capture, { if(it.length <= TruckOfflineReview.MAX_INPUT) { capture = it; result = null; sameScope=false } },
                    label = { Text("Запись CAN / candump") }, minLines = 3, maxLines = 6, modifier = Modifier.fillMaxWidth())
                MiniTextImportButton("Загрузить файл CAN / candump", TruckOfflineReview.MAX_INPUT) { capture = it; result = null; sameScope=false }
                Row { Checkbox(checked=sameScope,onCheckedChange={sameScope=it;result=null})
                    Text("Подтверждаю: обе записи относятся к одному ЭБУ, сеансу и типу DM") }
                Button(onClick = {
                    result = KamazReferenceCompare.compare(if(empty) "" else reference,empty,capture,
                        source.toIntOrNull() ?: -1,kind)
                }, enabled = sameScope && capture.isNotBlank() && source.isNotBlank() && (empty || reference.isNotBlank()),
                    modifier = Modifier.fillMaxWidth()) { Text("Сравнить") }
                result?.let { compared ->
                    Text(when(compared.outcome) {
                        KamazCompareOutcome.MATCHING_OBSERVATIONS -> "Наблюдаемые пары SPN/FMI совпадают"
                        KamazCompareOutcome.DIFFERENT -> "Обнаружены расхождения"
                        KamazCompareOutcome.INCOMPLETE -> "Недостаточно данных для сравнения"
                    })
                    SelectionContainer { Text(compared.details.joinToString("\n")) }
                }
                Text("Не сохраняет записи и не отправляет команды адаптеру.")
            }
        }, confirmButton = { TextButton(onClick = onClose) { Text("Назад") } })
}
