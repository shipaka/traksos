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
    fun describe(code: ImportedEngineDtc): String =
        "SPN " + code.spn + " / FMI " + code.fmi + "\n" +
            (TruckStandardReference.spn(code.spn) ?: "Параметр отсутствует в справочнике") + "\n" +
            (TruckStandardReference.j1939Fmi(code.fmi) ?: "Тип отказа требует уточнения")
}

@Composable
fun KamazEngineReadDialog(onRawCapture: () -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    var input by remember { mutableStateOf("") }
    var report by remember { mutableStateOf<ImportedEngineReport?>(null) }
    var copied by remember { mutableStateOf(false) }
    var m240Confirmed by remember { mutableStateOf(false) }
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
                Button(onClick = { report = KamazEngineReport.parse(input); copied = false },
                    enabled = input.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text("Расшифровать ошибки") }
                Row {
                    Checkbox(checked = m240Confirmed, onCheckedChange = { m240Confirmed = it; copied = false })
                    Text("Сверена версия М240 AEC 07.05.119 (11.04.2018). Показать справочные соответствия.")
                }
                report?.let { result ->
                    Text("Импортировано кодов: " + result.codes.size + "; непринятых строк: " + result.rejectedLines)
                    if (result.codes.isEmpty()) Text("Нет распознанных кодов. Состояние ЭБУ неизвестно.")
                    val output = "Ручной импорт. Статус активности и источник не подтверждены.\n" +
                        result.codes.joinToString("\n\n") { code ->
                            KamazEngineReport.describe(code) + if (m240Confirmed) {
                                KamazM240Reference.lookup(code.spn, code.fmi)?.let { "\nМ240: " + it.pCode + " — " + it.label + " (справочник, стр. " + it.page + ")" } ?: "\nМ240: нет проверенного соответствия в текущей выборке"
                            } else ""
                        } +
                        "\nНепринятых строк: " + result.rejectedLines
                    SelectionContainer { Text(output) }
                    if (result.codes.isNotEmpty()) OutlinedButton(onClick = {
                        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        if (clipboard != null) {
                            clipboard.setPrimaryClip(ClipData.newPlainText("TrakSOS КамАЗ", output)); copied = true
                        }
                    }, modifier = Modifier.fillMaxWidth()) { Text(if (copied) "Скопировано" else "Скопировать результат") }
                }
                HorizontalDivider()
                OutlinedButton(onClick = onRawCapture, modifier = Modifier.fillMaxWidth()) { Text("Импорт J1939 DM1/DM2, CAN или UDS") }
                Text("Расшифровка стандартных полей не заменяет заводскую диагностику. Не вводите VIN и персональные данные.")
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("Закрыть") } }
    )
}
