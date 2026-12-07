package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

// Internal, manual source-review preview. No published DTC import, no ECU I/O.
internal enum class MazCandidateTable(val title: String, val system: String, val source: String, val scope: String) {
    WABCO_ABS("WABCO ABS · 437040-3902002 РЭ, табл. 4.5", "BRAKES",
        "https://mazcom.ru/upload/iblock/1e3/1e34914a5b08f1119dce748fad96ef15.pdf",
        "Стр. 139, 2011. Только перечисленные исполнения МАЗ с соответствующим ABS WABCO. A/B/C/D — обозначения из РЭ, не расположение колеса."),
    WABCO_ECAS("WABCO ECAS · двухгрупповые коды", "SUSPENSION",
        "https://mazprice.ru/articles/diagnostika-i-vozmozhnye-povrezhdeniya-ecas",
        "Вторичный справочник; заводская страница и ревизия ЭБУ требуют проверки. Не переносить на все системы ECAS."),
    EKRAN_ECAS("Экран ECAS · двухгрупповые коды", "SUSPENSION",
        "https://mazprice.ru/articles/diagnostika-i-vozmozhnye-povrezhdeniya-ecas",
        "Вторичный справочник; заводская страница и ревизия ЭБУ требуют проверки. Не использовать таблицу WABCO.")
}

internal data class MazCandidateRow(val table: MazCandidateTable, val code: String, val description: String, val isFault: Boolean)
internal data class MazEcuIndexRow(val system: String, val id: String, val name: String)
internal data class MazCandidateData(val rows: List<MazCandidateRow>, val ecus: List<MazEcuIndexRow>)

internal object MazCandidateLookup {
    private val codePattern = Regex("[0-9]+-[0-9]+")
    private val absVariants = listOf("437040", "437041", "437043", "437141", "437143")
    fun variantsFor(family: String): List<String> = absVariants.filter {
        it == family || (family in setOf("4370", "4371") && it.startsWith(family))
    }
    fun tablesFor(maker: String, family: String, system: String): List<MazCandidateTable> =
        if (maker != "МАЗ") emptyList() else MazCandidateTable.entries.filter {
            it.system == system && (it != MazCandidateTable.WABCO_ABS || variantsFor(family).isNotEmpty())
        }
    fun parse(text: String): MazCandidateData {
        val rows = mutableListOf<MazCandidateRow>()
        val ecus = mutableListOf<MazEcuIndexRow>()
        text.lineSequence().filter { it.isNotBlank() }.forEach { line ->
            val cells = line.split('\t', limit = 4)
            require(cells.size == 4 && cells.all { it.isNotBlank() })
            when(cells[0]) {
                "FAULT", "STATUS" -> {
                    require(codePattern.matches(cells[2]))
                    rows += MazCandidateRow(MazCandidateTable.valueOf(cells[1]), cells[2], cells[3], cells[0] == "FAULT")
                }
                "ECU" -> ecus += MazEcuIndexRow(cells[1], cells[2], cells[3])
                else -> error("Unknown candidate record kind")
            }
        }
        require(rows.map { it.table to it.code }.distinct().size == rows.size)
        require(ecus.map { it.id }.distinct().size == ecus.size)
        return MazCandidateData(rows.toList(), ecus.toList())
    }
    fun lookup(data: MazCandidateData, maker: String, family: String, system: String,
               table: MazCandidateTable, code: String, variant: String, confirmed: Boolean): MazCandidateRow? {
        if (!confirmed || table !in tablesFor(maker, family, system)) return null
        if (table == MazCandidateTable.WABCO_ABS && variant !in variantsFor(family)) return null
        val normalized = code.trim()
        if (!codePattern.matches(normalized)) return null
        return data.rows.singleOrNull { it.table == table && it.code == normalized }
    }
}

@Composable
internal fun MazCandidateLookupContent(maker: String, family: String, system: TruckSystem) {
    if (!BuildConfig.DEBUG || maker != "МАЗ" || system == TruckSystem.UNKNOWN) return
    val context = LocalContext.current
    val data = remember(context) {
        runCatching { context.assets.open("maz-candidate-lookup.tsv").bufferedReader().use { MazCandidateLookup.parse(it.readText()) } }.getOrNull()
    }
    var expanded by remember(maker, family, system) { mutableStateOf(false) }
    val tables = MazCandidateLookup.tablesFor(maker, family, system.name)
    val ecus = data?.ecus.orEmpty().filter { it.system == system.name }
    if (tables.isEmpty() && ecus.isEmpty()) return
    OutlinedButton(onClick={ expanded = !expanded }, modifier=Modifier.fillMaxWidth()) {
        Text(if(expanded) "Скрыть справочник МАЗ (тест)" else "Справочник МАЗ (тест)")
    }
    if (!expanded) return
    Text("Предварительный справочник. Не результаты чтения ЭБУ. Применимость проверяется вручную.", style=MaterialTheme.typography.bodySmall)
    if(data == null) {
        Text("Тестовые данные недоступны.")
        return
    }
    if (ecus.isNotEmpty()) {
        Text("Названия блоков по производителю (не привязка к этой машине)")
        ecus.forEach { Text(it.name, style=MaterialTheme.typography.bodySmall) }
        Text("Источник: https://www.scanmatik.ru/applicability/scanmatik2/MAZ_2.pdf · 2.22.4", style=MaterialTheme.typography.bodySmall)
    }
    var chosen by remember(maker, family, system) { mutableStateOf<MazCandidateTable?>(null) }
    tables.forEach { table ->
        TextButton(onClick={ chosen = table }) { Text((if(chosen == table) "✓ " else "") + table.title) }
    }
    val table = chosen ?: return
    Text(table.scope, style=MaterialTheme.typography.bodySmall)
    Text(table.source, style=MaterialTheme.typography.bodySmall)
    var variant by remember(table, family) { mutableStateOf("") }
    if (table == MazCandidateTable.WABCO_ABS) {
        Text("Точное исполнение по документам")
        MazCandidateLookup.variantsFor(family).forEach { item ->
            TextButton(onClick={variant = item}) { Text((if(variant == item) "✓ " else "") + item) }
        }
    }
    var confirmed by remember(table, variant) { mutableStateOf(false) }
    Row {
        Checkbox(checked=confirmed, onCheckedChange={confirmed=it})
        Text("Сверил тип блока и таблицу по документации")
    }
    var code by remember(table, variant) { mutableStateOf("") }
    OutlinedTextField(code, { if(it.length <= 16) code = it },
        label={Text("Две группы вспышек, например 2-1")}, singleLine=true,
        enabled=confirmed && (table != MazCandidateTable.WABCO_ABS || variant.isNotEmpty()),
        modifier=Modifier.fillMaxWidth())
    if (code.isNotBlank() && confirmed) {
        val hit = MazCandidateLookup.lookup(data,maker,family,system.name,table,code,variant,confirmed)
        if (hit == null) Text("Нет точного совпадения в выбранной таблице.")
        else {
            Text(if(hit.isFault) "Справочная расшифровка: " + hit.description else "Справочный статус: " + hit.description)
            Text("Не является подтверждением исправности или неисправности машины. SPN/FMI не преобразуются.",style=MaterialTheme.typography.bodySmall)
        }
    }
    HorizontalDivider()
}
