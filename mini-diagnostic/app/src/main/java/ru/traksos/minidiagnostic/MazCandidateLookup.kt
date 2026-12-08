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
        "Вторичный справочник; заводская страница и ревизия ЭБУ требуют проверки. Не использовать таблицу WABCO."),
    YAMZ530_B2("ЯМЗ-5340/536 · OBD, таблица Б2 (2015)", "ENGINE",
        "https://vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf",
        "Только указанная таблица Б2, стр. 111 и 124, с бортовой диагностикой. Не Б1 и не EDC17. Четыре спорных сопоставления SPN 175 исключены."),
    YAMZ650_2009("ЯМЗ-650 · руководство по ремонту (2009)", "ENGINE",
        "https://mymotorlist.com/wp-content/uploads/manuals/ymz650-remont.pdf",
        "Первое издание 2009, стр. 85–92 и 99. Не переносить на ЯМЗ-651/653 и другие редакции. Все варианты значения сохраняются."),
    YAMZ651_2012("ЯМЗ-651 · руководство по ремонту (2012)", "ENGINE",
        "https://sdsyar.ru/yamz/production/yamz-650/rukovodstvo651/rukovodstvo-rem-yamz-651-2012g.pdf#page=80",
        "Раздел 7, индексированный текст; изображение таблицы не проверено. Не переносить на ЯМЗ-650 (2009), ЯМЗ-530 или другой ЭБУ. Сверить точную редакцию; неоднозначные значения перечислены."),
    MMZ_D245E4_2014("ММЗ Д-245 Евро-4 · таблица Ж1 (2014)", "ENGINE",
        "https://dizelmmz.ru/f/rukovodstvo_po_ekspluatacii_d245e4.pdf",
        "РЭ 245Е4-0000100, стр. 142–153; Д-245.7Е4/9Е4/35Е4. Сверить двигатель и исполнение ЭБУ. Требуется полный P-код + SPN/FMI; отдельный P-код не определяет значение.")
}

internal data class MazCandidateRow(val table: MazCandidateTable, val code: String, val description: String, val isFault: Boolean)
internal data class MazEcuIndexRow(val system: String, val id: String, val name: String)
internal data class MazConfigurationRow(val family: String, val model: String, val description: String)
internal data class MazCandidateData(val rows: List<MazCandidateRow>, val ecus: List<MazEcuIndexRow>, val configurations: List<MazConfigurationRow>)

internal object MazCandidateLookup {
    fun available(debug: Boolean, pilot: Boolean, founderRequired: Boolean, founderActive: Boolean): Boolean =
        debug || (pilot && founderRequired && founderActive)

    private val blinkPattern = Regex("[0-9]+-[0-9]+")
    private val spnPattern = Regex("SPN [0-9]+ FMI [0-9]+")
    private val puPattern = Regex("[PU][0-9A-F]{4}")
    private val pPattern = Regex("P[0-9A-F]{4}")
    private val mmzPattern = Regex("P[0-9A-F]{4} SPN [0-9]+ FMI [0-9]+")
    private fun validCode(table: MazCandidateTable, code: String): Boolean = when(table) {
        MazCandidateTable.YAMZ530_B2 -> spnPattern.matches(code)
        MazCandidateTable.YAMZ650_2009 -> puPattern.matches(code)
        MazCandidateTable.YAMZ651_2012 -> pPattern.matches(code)
        MazCandidateTable.MMZ_D245E4_2014 -> mmzPattern.matches(code)
        else -> blinkPattern.matches(code)
    }
    fun configurationsFor(data: MazCandidateData, maker: String, family: String): List<MazConfigurationRow> =
        if(maker != "МАЗ") emptyList() else data.configurations.filter { it.family == family || it.model == family }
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
        val configs = mutableListOf<MazConfigurationRow>()
        text.lineSequence().filter { it.isNotBlank() }.forEach { line ->
            val cells = line.split('\t', limit = 4)
            require(cells.size == 4 && cells.all { it.isNotBlank() })
            when(cells[0]) {
                "FAULT", "STATUS" -> {
                    val table = MazCandidateTable.valueOf(cells[1])
                    require(validCode(table,cells[2]))
                    rows += MazCandidateRow(table, cells[2], cells[3], cells[0] == "FAULT")
                }
                "ECU" -> ecus += MazEcuIndexRow(cells[1], cells[2], cells[3])
                "CONFIG" -> {
                    require(Regex("[0-9]{4}").matches(cells[1]) && cells[2].startsWith(cells[1]))
                    configs += MazConfigurationRow(cells[1], cells[2], cells[3])
                }
                else -> error("Unknown candidate record kind")
            }
        }
        require(rows.map { it.table to it.code }.distinct().size == rows.size)
        require(ecus.map { it.id }.distinct().size == ecus.size)
        require(configs.map { it.model }.distinct().size == configs.size)
        return MazCandidateData(rows.toList(), ecus.toList(), configs.toList())
    }
    // Browse within a manually selected source table, never infer ECU fitment.
    fun browse(data:MazCandidateData,maker:String,family:String,system:String,
               table:MazCandidateTable,query:String,variant:String,confirmed:Boolean):List<MazCandidateRow> {
        if(!confirmed || table !in tablesFor(maker,family,system))return emptyList()
        if(table==MazCandidateTable.WABCO_ABS && variant !in variantsFor(family))return emptyList()
        val q=query.trim()
        if(q.length>100 || q.any{it.isISOControl()})return emptyList()
        return data.rows.filter{it.table==table && (q.isEmpty() ||
            it.code.contains(q,ignoreCase=true) || it.description.contains(q,ignoreCase=true))}
    }
    fun lookup(data: MazCandidateData, maker: String, family: String, system: String,
               table: MazCandidateTable, code: String, variant: String, confirmed: Boolean): MazCandidateRow? {
        if (!confirmed || table !in tablesFor(maker, family, system)) return null
        if (table == MazCandidateTable.WABCO_ABS && variant !in variantsFor(family)) return null
        val normalized = code.trim().uppercase(java.util.Locale.ROOT)
        if (!validCode(table,normalized)) return null
        return data.rows.singleOrNull { it.table == table && it.code == normalized }
    }
}

@Composable
internal fun MazCandidateLookupContent(maker: String, family: String, system: TruckSystem) {
    if (maker != "МАЗ" || system == TruckSystem.UNKNOWN) return
    val context = LocalContext.current
    val founderActive by produceState(false, context) {
        if (!BuildConfig.DEBUG && BuildConfig.MINI_PILOT_BUILD && MiniFounderGrant.enabled()) {
            value = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { MiniFounderGrant.active(context) }
        }
    }
    if (!MazCandidateLookup.available(BuildConfig.DEBUG, BuildConfig.MINI_PILOT_BUILD,
            MiniFounderGrant.enabled(), founderActive)) return
    val data = remember(context) {
        runCatching { context.assets.open("maz-candidate-lookup.tsv").bufferedReader().use { MazCandidateLookup.parse(it.readText()) } }.getOrNull()
    }
    val repairReference = remember(context) {
        runCatching { context.assets.open("maz-repair-reference.tsv").bufferedReader().use { MazRepairReference.parse(it.readText()) } }.getOrNull()
    }
    var expanded by remember(maker, family, system) { mutableStateOf(false) }
    val tables = MazCandidateLookup.tablesFor(maker, family, system.name)
    val ecus = data?.ecus.orEmpty().filter { it.system == system.name }
    val configs = if(system == TruckSystem.ENGINE || system.name == "TRANSMISSION") data?.let { MazCandidateLookup.configurationsFor(it,maker,family) }.orEmpty() else emptyList()
    if (tables.isEmpty() && ecus.isEmpty() && configs.isEmpty()) return
    OutlinedButton(onClick={ expanded = !expanded }, modifier=Modifier.fillMaxWidth()) {
        val label = if (BuildConfig.DEBUG) "Справочник МАЗ (тест)" else "Справочник МАЗ"
        Text(if (expanded) "Скрыть: $label" else label)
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
    if (configs.isNotEmpty()) {
        var showConfigs by remember(maker, family, system) { mutableStateOf(false) }
        TextButton(onClick={showConfigs = !showConfigs}) { Text("Комплектации по каталогу ("+configs.size+")") }
        if(showConfigs) {
            Text("Сведения о вариантах, не определение установленного ЭБУ.")
            configs.forEach { Text(it.model + " · " + it.description, style=MaterialTheme.typography.bodySmall) }
        }
    }
    val exactWiring = repairReference?.wiringForExactModel(maker, family).orEmpty()
    if (exactWiring.isNotEmpty()) {
        var showWiring by remember(maker, family, system) { mutableStateOf(false) }
        TextButton(onClick = { showWiring = !showWiring }) { Text("Указатель схем (" + exactWiring.size + ")") }
        if (showWiring) {
            Text("Индекс документов; схемы и распиновки не проверены.", style = MaterialTheme.typography.bodySmall)
            exactWiring.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
        }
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
        Text("Сверил двигатель, тип блока и таблицу по документации")
    }
    var query by remember(table,variant){mutableStateOf("")}
    var page by remember(table,variant,query,confirmed){mutableIntStateOf(0)}
    var selected by remember(table,variant,query,confirmed){mutableStateOf<MazCandidateRow?>(null)}
    val canBrowse=confirmed && (table!=MazCandidateTable.WABCO_ABS || variant.isNotEmpty())
    if(!canBrowse){
        Text("Сверьте исполнение таблицы для просмотра. Подключать адаптер и вводить код не требуется.")
    }else{
        OutlinedTextField(query,{query=it.take(100)},label={Text("Поиск по коду или описанию (необязательно)")},
            singleLine=true,modifier=Modifier.fillMaxWidth())
        val rows=remember(data,maker,family,system,table,query,variant,confirmed){
            MazCandidateLookup.browse(data,maker,family,system.name,table,query,variant,confirmed)
        }
        Text("Записей: "+rows.size)
        if(rows.isEmpty())Text("Нет совпадений. Сбросьте поиск или выберите другую таблицу.")
        val hit=selected
        if(hit!=null){
            TextButton(onClick={selected=null}){Text("К списку ошибок")}
            Text(hit.code,style=MaterialTheme.typography.titleMedium)
            Text(if(hit.isFault) "Справочная расшифровка: "+hit.description else "Справочный статус: "+hit.description)
            val recommendations=repairReference?.forFault(hit).orEmpty()
            if(recommendations.isNotEmpty()){
                Text("Рекомендации по проверке (предварительные)")
                recommendations.forEach{Text(it,style=MaterialTheme.typography.bodySmall)}
            }
            Text("Нормативы и распиновки сверяйте по артикулу и заводской документации. Справочник не подтверждает неисправность машины.",style=MaterialTheme.typography.bodySmall)
        }else{
            rows.drop(page*12).take(12).forEach{row->
                OutlinedCard(onClick={selected=row},modifier=Modifier.fillMaxWidth()){
                    Column(Modifier.padding(12.dp)){
                        Text(row.code,style=MaterialTheme.typography.titleSmall)
                        Text(row.description,style=MaterialTheme.typography.bodySmall)
                    }
                }
            }
            MiniReferencePager(page,rows.size,12){page=it}
        }
    }
    HorizontalDivider()
}
