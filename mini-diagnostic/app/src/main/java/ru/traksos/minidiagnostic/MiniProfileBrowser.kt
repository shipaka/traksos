package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun MiniProfileBrowser(initial: String, close: () -> Unit) {
    var query by remember(initial) { mutableStateOf(initial) }
    var filter by remember { mutableStateOf<CardProof?>(null) }
    var menu by remember { mutableStateOf(false) }
    var expanded by remember(query, filter) { mutableStateOf<Int?>(null) }
    var recorded by remember { mutableStateOf(false) }
    if (recorded) {
        MiniRecordedPanel { recorded = false }
        return
    }
    val found = remember(query) { MiniProfileIndex.find(query) }
    val paired = MiniProfileExchange.tagged(query)
    val exchange = remember(query) { MiniProfileExchange.read(query) }
    val legacy = remember(query) {
        if (paired) exchange?.legacy else MiniProfileLegacyRead.cdp(query) ?: MiniProfileLegacyRead.read(query)
    }
    val notes = remember(query,filter) {
        if (filter != null) emptyList() else MiniOemLabelIndex.find(exchange?.part ?: query)
    }
    val lookup = remember(query) { MiniProfileLegacyRead.code(query) }
    val canInput = query.trim().startsWith("CAN:", true)
    val report = remember(query) { if (canInput) MiniProfileCanRead.read(query) else null }
    val groups = remember(found) { found.groupingBy { it.card.proof }.eachCount() }
    val results = remember(found, filter) { found.filter { filter == null || it.card.proof == filter } }
    MiniFullscreenDialog("Профили блоков", close, showConnection = false) {
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedTextField(query, { query = if (it.length <= 800) it else "Кадр длиннее 800 символов" }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                label = { Text("ЭБУ, артикул, адрес или кадр") })
            if (!paired && query.trim().substringBefore(':').uppercase() in setOf("J1587", "KWP")) {
                Text("J1587 · кадр с контрольной суммой для PID 194, 234, 243 или запроса PID 128. Секции PID 192 одной передачи разделите знаком +. KWP · ответ 5A, 57 или 58 на F0.",
                    style = MaterialTheme.typography.bodySmall)
            }
            if ("*194" in query && legacy == null)
                Text("Для строки CDP+ укажите MID из того же сеанса перед *194. Числа после *194 десятичные.", style = MaterialTheme.typography.bodySmall)
            if (query.isBlank()) Text("Примеры · 4460046120, FAW J6P, Рено MID 136 PSID 21. Для пары введите UDS:, PGR:, KWP: или J1587: и разделите запрос и ответ знаком >.", style = MaterialTheme.typography.bodySmall)
            if (canInput && report == null) {
                Text("Пример · CAN: 500 18DA10F2 18DAF210. После адресов можно добавить собранный ответ без заголовков ISO-TP и заполнения.",
                    style = MaterialTheme.typography.bodySmall)
            }
            if (query.trim().startsWith("DID:", true)) {
                val id = query.substringAfter(':').trim().uppercase().replace(" ", "")
                val label = MiniProfileCanRead.didName(id)
                Text(if (label == null) "Введите DID, например DID: F191" else
                    "$id · $label. Показаны только упоминания в записях и документации. Поддержка на машине требует проверки.",
                    style = MaterialTheme.typography.bodySmall)
            }
            Box {
                TextButton(onClick = { menu = true }) {
                    Text((filter?.label ?: "Все профили") + " · " + results.size + (if (notes.isEmpty()) "" else " + ${notes.size} справок") + " ▾")
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(text = { Text("Все варианты · " + found.size) },
                        onClick = { filter = null; menu = false })
                    groups.forEach { (proof, count) ->
                        DropdownMenuItem(text = { Text(proof.label + " · " + count) },
                            onClick = { filter = proof; menu = false })
                    }
                }
            }
            if (results.isEmpty() && notes.isEmpty() && !paired && report == null)
                Text("Совпадений нет. Снимите фильтр или уточните адрес.")
            LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (query.isBlank()) item {
                    OutlinedButton({ recorded = true }, modifier = Modifier.fillMaxWidth()) {
                        Text("Разобрать журнал Mini или USB")
                    }
                }
                if (paired) item {
                    SelectionContainer {
                        Text(if (exchange != null) exchange.text + "\n" +
                            (if (results.isEmpty()) "Отдельной карточки по адресу в этой выборке нет."
                             else "Профили по адресу требуют сверки с номером блока.")
                        else when (query.substringBefore(':').trim().uppercase()) {
                            "PGR" -> "Нужны адрес и полные данные Scania из одного обмена. Пример · PGR: 250 18DA30FA 17FFFF > 18DAFA30 5700"
                            "UDS" -> "Пара не распознана. Пример · UDS: 500 7E0 190208 > 7E8 5902AF12345608. Нужны две полные посылки без заголовков ISO-TP."
                            "J1587" -> "Проверьте MID, PID и суммы. Пример · J1587: AC80C2888A > 88C200B6"
                            else -> "Проверьте адреса, длину, сервис и суммы. Пример · KWP: 8310F017FFFF98 > 82F0105700D9"
                        },style = MaterialTheme.typography.bodySmall)
                    }
                }
                if (notes.isNotEmpty()) item {
                    Text("Сверка по блоку · ${notes.size}. Данные не включают подключение.",
                        style = MaterialTheme.typography.titleSmall)
                }
                items(notes) { note ->
                    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                        SelectionContainer {
                            Column(Modifier.padding(12.dp),verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(note.scope + " · " + note.system,style = MaterialTheme.typography.titleSmall)
                                Text(note.identifier + " · " + note.detail)
                                Text(note.origin + ". " + note.next,style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
                if (notes.isNotEmpty() && results.isNotEmpty()) item {
                    Text("Профили по каталогу · ${results.size}",style = MaterialTheme.typography.titleSmall)
                }
                if (legacy != null && !paired) item {
                    Text(legacy.title, style = MaterialTheme.typography.bodyMedium)
                }
                if (report != null) item {
                    SelectionContainer {
                        Text(report.summary + if (found.isEmpty()) "\nПара вне каталога. Модель не определена."
                            else "\nПоиск по адресам и скорости. Модель и SIM сверить отдельно.",
                            style = MaterialTheme.typography.bodySmall)
                    }
                }
                items(results, key = { it.number }) { r ->
                    val card = r.card
                    OutlinedCard(onClick = { expanded = if (expanded == r.number) null else r.number },
                        modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(listOf(r.make, r.model, card.title).filter(String::isNotBlank).joinToString(" · "),
                                style = MaterialTheme.typography.titleSmall)
                            Text(r.ref + " · SIM " + r.sim + " · ключ " + r.key)
                            Text(card.proof.label, color = MaterialTheme.colorScheme.primary,
                                style = MaterialTheme.typography.bodySmall)
                            lookup?.let { code ->
                                MiniProfileLegacyRead.label(r, code)?.let { Text(it) }
                            }
                            if (expanded == r.number) SelectionContainer {
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    val route = r.connection
                                    if (r.legacyNote.isNotEmpty()) ProfileField("Исполнение для сверки", r.legacyNote)
                                    if (legacy != null && legacy.codes.isNotEmpty())
                                        ProfileField("Из журнала · сверить исполнение", legacy.lines(r))
                                    Text(r.name, style = MaterialTheme.typography.bodySmall)
                                    if (card.edition.isNotBlank()) Text(card.edition)
                                    if (card.component.isNotBlank()) Text("Для сверки · " + card.component)
                                    if (r.modelNote.isNotEmpty()) ProfileField("Исполнение по документации", r.modelNote)
                                    Text(route.method, style = MaterialTheme.typography.titleSmall)
                                    Text(route.address)
                                    if (r.context.isNotEmpty()) Text("Запись · " + r.context)
                                    ProfileField("Как подключаться", card.connection)
                                    ProfileField("CDP+ · только для сравнения", card.command)
                                    ProfileField("Идентификация и ошибки", card.identification)
                                    if (card.parameters.isNotEmpty()) ProfileField("Поля J1587 для сверки", card.parameterGuide)
                                    ProfileField("Что проверить", card.missing)
                                    r.canRoute?.let { pair ->
                                        TextButton(onClick = {
                                            filter = null
                                            query = "CAN: ${pair.rate} ${pair.tx} ${pair.rx}"
                                        }) { Text("Все варианты с этой парой CAN") }
                                        var showServices by remember(r.ref) { mutableStateOf(false) }
                                        TextButton(onClick = { showServices = !showServices }) {
                                            Text(if (showServices) "Скрыть команды" else "Команды чтения для сверки")
                                        }
                                        if (showServices) Text(MiniProfileCanRead.services(r), style = MaterialTheme.typography.bodySmall)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProfileField(label: String, value: String) {
    Text(label, style = MaterialTheme.typography.titleSmall)
    Text(value, style = MaterialTheme.typography.bodySmall)
}
