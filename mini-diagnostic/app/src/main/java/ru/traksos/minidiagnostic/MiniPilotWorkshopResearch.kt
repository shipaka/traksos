package ru.traksos.minidiagnostic

import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

// Owner-pilot ONLY. This is a manual source browser, not DTC fitment or an ECU operation.
internal enum class PilotWorkshopSource(val maker: String, val title: String, val asset: String) {
    HINO_R5("Hino", "Dutro N04C-TF · Denso 2003 · 135 контактов", "hino-n04ctf-electrical-r5-20261207.json"),
    ISUZU_R5("Isuzu", "ELF 4HK1 / 4JJ1 · Denso 2009", "isuzu-elf-electrical-r5-20261207.json"),
    ISUZU_R6("Isuzu", "ELF 4HK1 / GM560 6HK1 · Denso 2004 · 154 контакта", "isuzu-denso-2004-electrical-giga-manuals-r6-20261207.json"),
    SHACMAN_R29("Shacman", "X6000 / X5000 / F3000 / X3000 · предохранители и реле", "shacman-electrical-r29-2026-12-07.json");

    companion object {
        fun options(maker: String?, system: TruckSystem): List<PilotWorkshopSource> =
            entries.filter { (maker == null || it.maker.equals(maker, true)) &&
                (system == TruckSystem.UNKNOWN || if (it == SHACMAN_R29)
                    system in setOf(TruckSystem.BODY, TruckSystem.ENGINE, TruckSystem.VEHICLE_CONTROL)
                else system == TruckSystem.ENGINE) }
    }
}

internal data class PilotWorkshopCard(val group: String, val scope: String, val title: String,
    val details: List<String>, val source: String, val aliases: String = "")

internal object MiniPilotWorkshopResearch {
    const val PAGE_SIZE = 12
    fun matching(cards: List<PilotWorkshopCard>, group: String, query: String): List<PilotWorkshopCard> {
        val q = query.trim()
        return cards.filter { it.group == group && (q.isEmpty() ||
            listOf(it.title, it.aliases, it.details.joinToString(" ")).any { value -> value.contains(q, true) }) }
    }
    fun page(cards: List<PilotWorkshopCard>, page: Int): List<PilotWorkshopCard> =
        if (page < 0 || page > cards.size / PAGE_SIZE) emptyList() else cards.drop(page * PAGE_SIZE).take(PAGE_SIZE)

    private fun JSONObject.s(key: String) = if (isNull(key)) "" else optString(key)
    private fun JSONObject.objects(key: String): List<JSONObject> =
        optJSONArray(key)?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.orEmpty()
    private fun JSONObject.strings(key: String): List<String> =
        optJSONArray(key)?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty()
    private fun JSONObject.numbers(key: String): String =
        optJSONArray(key)?.let { a -> (0 until a.length()).joinToString(", ") { a.get(it).toString() } }.orEmpty()
    private fun JSONObject.referenceValue(): String {
        if (!isNull("value")) return s("value")
        return listOfNotNull(s("min").takeIf { it.isNotBlank() }?.let { "от $it" },
            s("max").takeIf { it.isNotBlank() }?.let { "до $it" },
            s("minExclusive").takeIf { it.isNotBlank() }?.let { "выше $it" },
            s("maxExclusive").takeIf { it.isNotBlank() }?.let { "ниже $it" }).joinToString(" ")
    }
    private fun nonempty(vararg values: String) = values.filter { it.isNotBlank() }

    // Only bundled, explicitly allowlisted inputs. No network or import.
    fun load(context: Context, source: PilotWorkshopSource): List<PilotWorkshopCard> {
        val content = context.assets.open("pilot-workshop/" + source.asset).use { stream ->
            val bytes = stream.readBytes()
            require(bytes.size in 1..512 * 1024)
            bytes.toString(Charsets.UTF_8)
        }
        val root = JSONObject(content)
        return when(source) {
            PilotWorkshopSource.HINO_R5 -> hino(root)
            PilotWorkshopSource.ISUZU_R5 -> isuzuR5(root)
            PilotWorkshopSource.ISUZU_R6 -> isuzuR6(root)
            PilotWorkshopSource.SHACMAN_R29 -> shacman(root)
        }.also { require(it.isNotEmpty() && it.all { c -> c.group.isNotBlank() && c.scope.isNotBlank() &&
            c.title.isNotBlank() && c.source.startsWith("https://") }) }
    }

    private fun hino(root: JSONObject): List<PilotWorkshopCard> {
        require(root.getString("status") == "research_only_not_importable")
        return root.objects("records").map { row ->
            require(!row.getBoolean("publish"))
            val source = row.getJSONObject("source")
            val measurements = row.objects("referencePoints").map { m ->
                "Справочная точка: " + m.referenceValue() + " " + m.s("unit") + " · " + m.s("condition")
            }
            PilotWorkshopCard("N04C-TF · Denso 00400058E · 2003", row.getString("scope"),
                row.getString("component"), listOf("Контакты именно ЭБУ: " + row.numbers("ecuTerminals"),
                    row.getString("firstCheck")) + measurements + listOf(root.getString("warning")),
                source.getString("url") + " · стр. " + source.getInt("printedPage"), row.getString("id"))
        }
    }

    private fun isuzuR5(root: JSONObject): List<PilotWorkshopCard> {
        require(!root.getBoolean("publish") && root.getString("status") == "research_only_not_importable")
        val sources = root.objects("sources").associateBy { it.getString("id") }
        val denso = sources.getValue("denso")
        val parts = root.objects("parts").associateBy { it.getString("id") }
        val measurements = root.objects("measurements").associateBy { it.getString("id") }
        val held = root.objects("holds").flatMap { it.strings("ids") }.toSet()
        return root.objects("cards").map { row ->
            require(!row.getBoolean("publish"))
            val selectedParts = row.strings("parts").map { parts.getValue(it) }
            val candidates = row.strings("related_code_candidates")
            val selectedMeasurements = row.strings("measurements").map { measurements.getValue(it) }
            // HTML-only typical data and held values are excluded; keep the omission explicit.
            val safeMeasurements = selectedMeasurements.filter { it.s("source_id") == "denso" && it.s("id") !in held }
            val details = mutableListOf(row.getString("first_check_ru"))
            if (candidates.isNotEmpty()) details += "Коды-кандидаты (не подтверждение применимости): " + candidates.joinToString()
            selectedParts.forEach { p ->
                details += "Каталожная ссылка " + p.s("scope") + ": Denso " + p.s("denso") + " / OEM " + p.s("oem") +
                    " · стр. " + p.s("page") + ". " + p.s("fitment")
            }
            safeMeasurements.forEach { m ->
                details += "Справочная характеристика " + m.s("scope") + ": " + m.referenceValue() + " " + m.s("unit") +
                    " · " + m.s("condition") + " · стр. " + m.s("page") + ". " + m.s("note")
            }
            if (safeMeasurements.size != selectedMeasurements.size) details += "Непроверенные/спорные измерения скрыты."
            details += "Номинальная характеристика не является допуском. Распиновка жгута не установлена."
            PilotWorkshopCard("ELF · Denso 00400601EA · 2009", "4HK1 / 4JJ1: только после сверки двигателя, детали и варианта; " +
                "не переносить между двигателями. " + selectedParts.map { it.s("scope") }.distinct().joinToString(),
                row.getString("title"), details, denso.getString("url") + " · 00400601EA, 2009-07", candidates.joinToString())
        }
    }

    private fun isuzuR6(root: JSONObject): List<PilotWorkshopCard> {
        require(!root.getBoolean("publish"))
        val source = root.getJSONObject("sources").getJSONObject("denso").getString("url")
        val pins = root.objects("pins").associateBy { it.getString("id") }
        fun group(engine: String) = "$engine · Denso 00400056E · 2004"
        fun scope(engine: String) = "$engine · Denso 00400056E, 2004-02, 154-контактный ЭБУ. Сверить артикул и вид разъёма. Не DLC; не переносить на 2009 и позднее."
        fun pinText(p: JSONObject) = p.s("pin") + " — " + p.s("label") + " · стр. " + p.s("page") +
            if (p.s("status") == "listed") "" else " · " + p.s("status") + " (не использовать для измерений)"
        val cards = root.objects("triage_cards").map { row ->
            require(!row.getBoolean("publish"))
            val engine = row.getString("engine")
            val referenced = row.strings("pins").map { pins.getValue(it) }
            require(referenced.all { it.s("engine") == engine })
            PilotWorkshopCard(group(engine), scope(engine), row.getString("title"),
                row.strings("steps") + referenced.map(::pinText) + listOf("Редакционные проверки, не заводская процедура."),
                source + " · 00400056E", row.strings("related_r2_pointers").joinToString())
        }
        val contactCards = pins.values.map { p ->
            require(!p.getBoolean("publish"))
            val engine = p.getString("engine")
            PilotWorkshopCard(group(engine), scope(engine), "Контакт " + p.s("pin") + " · " + p.s("label"),
                listOf(pinText(p), "Не подавать напряжение; проверять цепь только по оригинальной схеме и штатной процедуре."),
                source + " · стр. " + p.s("page"), p.getString("id"))
        }
        val referenceCards = root.objects("reference_points").map { row ->
            require(!row.getBoolean("publish"))
            val engine = row.getString("engine")
            PilotWorkshopCard(group(engine), scope(engine), "Характеристика: " + row.getString("quantity"),
                listOf(row.referenceValue() + " " + row.s("unit"), row.s("condition"),
                    "Не допуск диагностики и не разрешение повышать давление. Не вскрывать топливную систему под давлением."),
                source + " · стр. " + row.s("page"))
        }
        return cards + contactCards + referenceCards
    }

    private fun shacman(root: JSONObject): List<PilotWorkshopCard> {
        val sources = root.getJSONObject("sources")
        val locations = root.objects("locations")
        val guidance = root.getString("guidance")
        return root.objects("rows").map { row ->
            require(!row.getBoolean("publish") && !row.getBoolean("automaticSelection") && !row.getBoolean("measurementAuthorized"))
            val sourceId = row.getString("source")
            val panel = row.getString("panel")
            val source = sources.getJSONObject(sourceId)
            val caveat = row.s("caveat")
            val details = mutableListOf("Назначение: " + row.getString("load"))
            if (caveat.isNotBlank()) details += "Ограничение: $caveat"
            // Never give a replacement rating on a conflicting or unconfirmed row.
            if (caveat.isBlank() && !row.isNull("ratingA"))
                details += "Номинал в источнике: " + row.s("ratingA") + " А; сверить наклейку."
            else details += "Номинал не подтверждён для использования."
            if (row.s("terminal").isNotBlank()) details += "Обозначение в источнике: " + row.s("terminal") + " (не проверенная распиновка)"
            locations.filter { it.s("source") == sourceId && it.s("panel") == panel }.forEach {
                details += "Место по источнику: " + it.s("location")
            }
            details += guidance
            PilotWorkshopCard("$sourceId · $panel · " + source.getString("scope"), source.getString("scope"),
                row.getString("element") + " · " + row.getString("load"), details,
                source.getString("url") + " · " + row.s("locator") + " · " + source.getString("evidence"),
                row.s("position") + " " + row.s("terminal"))
        }
    }
}

@Composable
internal fun MiniPilotWorkshopResearchContent(maker: String?, system: TruckSystem) {
    val options = PilotWorkshopSource.options(maker, system)
    if (options.isEmpty()) return
    val context = LocalContext.current
    var expanded by remember(maker, system) { mutableStateOf(false) }
    var selected by remember(maker, system) { mutableStateOf<PilotWorkshopSource?>(null) }
    OutlinedButton(onClick = { expanded = !expanded }, modifier = Modifier.fillMaxWidth()) {
        Text(if (expanded) "Скрыть дополнительные ремонтные карточки" else "Дополнительные ремонтные карточки · пилот")
    }
    if (!expanded) return
    Text("Исследовательские сведения, не заводская подтверждённая база. Выберите точное исполнение ЭБУ или монтажного блока вручную. Не результаты диагностики.", style = MaterialTheme.typography.bodySmall)
    options.forEach { item ->
        TextButton(onClick = { selected = item }, modifier = Modifier.fillMaxWidth()) {
            Text(item.maker + " · " + item.title)
        }
    }
    val chosen = selected ?: return
    val result by produceState<Result<List<PilotWorkshopCard>>?>(null, chosen, context) {
        value = withContext(Dispatchers.IO) { runCatching { MiniPilotWorkshopResearch.load(context, chosen) } }
    }
    val cards = result?.getOrNull()
    if (cards == null) {
        Text(if (result == null) "Открытие локальных карточек…" else "Локальный пакет недоступен или повреждён.")
        return
    }
    var group by remember(chosen) { mutableStateOf<String?>(null) }
    var confirmed by remember(chosen, group) { mutableStateOf(false) }
    var query by remember(chosen, group) { mutableStateOf("") }
    var page by remember(chosen, group) { mutableIntStateOf(0) }
    cards.groupBy { it.group }.forEach { (key, rows) ->
        TextButton(onClick = { group = key }, modifier = Modifier.fillMaxWidth()) { Text(key + " (" + rows.size + ")") }
    }
    val activeGroup = group ?: return
    Text(activeGroup, style = MaterialTheme.typography.titleSmall)
    Row {
        Checkbox(checked = confirmed, onCheckedChange = { confirmed = it; page = 0 })
        Text("Сверены точная маркировка, комплектация, разъём и редакция источника")
    }
    if (!confirmed) return
    OutlinedTextField(query, { query = it.take(100); page = 0 }, label = { Text("Компонент, код, контакт или предохранитель") },
        singleLine = true, modifier = Modifier.fillMaxWidth())
    val matches = remember(cards, activeGroup, query) { MiniPilotWorkshopResearch.matching(cards, activeGroup, query) }
    Text("Карточек: " + matches.size)
    MiniPilotWorkshopResearch.page(matches, page).forEach { card ->
        Text(card.title, style = MaterialTheme.typography.titleSmall)
        Text(card.scope, style = MaterialTheme.typography.bodySmall)
        card.details.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
        Text("Источник: " + card.source, style = MaterialTheme.typography.bodySmall)
        HorizontalDivider()
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        TextButton(onClick = { page-- }, enabled = page > 0) { Text("Назад") }
        TextButton(onClick = { page++ }, enabled = (page + 1) * MiniPilotWorkshopResearch.PAGE_SIZE < matches.size) { Text("Далее") }
    }
}
