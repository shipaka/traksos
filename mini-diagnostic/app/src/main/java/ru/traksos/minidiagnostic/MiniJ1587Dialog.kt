package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

@Composable
internal fun MiniJ1587Entry(enabled: Boolean = true, initial: String = "") {
    var open by remember { mutableStateOf(false) }
    OutlinedButton(onClick = { open = true }, enabled = enabled, modifier = Modifier.fillMaxWidth()) {
        Text("J1587 · блоки и разбор кадров")
    }
    if (open) LegacyFrameDialog(initial) { open = false }
}

@Composable
private fun LegacyFrameDialog(initial: String, close: () -> Unit) {
    val editions = MiniJ1587Index.editions
    var scope by remember { mutableStateOf("") }
    var choose by remember { mutableStateOf(false) }
    var tab by remember { mutableStateOf(if (initial.isBlank()) 0 else 2) }
    var query by remember { mutableStateOf("") }
    var capture by remember { mutableStateOf(initial) }
    var submitted by remember { mutableStateOf(false) }
    val blocks = remember(scope,query) { MiniJ1587Index.search(query,scope) }
    val results = remember(submitted,scope,capture) {
        if (submitted) MiniJ1587Review.inspect(capture,scope) else emptyList()
    }
    Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().systemBarsPadding().imePadding().padding(horizontal = 12.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("J1708 / J1587",Modifier.weight(1f),style = MaterialTheme.typography.titleLarge)
                    TextButton(onClick = close) { Text("Закрыть") }
                }
                Box {
                    OutlinedButton(onClick = { choose = true },modifier = Modifier.fillMaxWidth()) {
                        Text(editions[scope]?.name ?: "Все исполнения")
                    }
                    DropdownMenu(expanded = choose,onDismissRequest = { choose = false }) {
                        DropdownMenuItem(text = { Text("Все исполнения") },onClick = { scope = ""; choose = false })
                        editions.forEach { (id,edition) ->
                            DropdownMenuItem(text = { Text(edition.name) },onClick = { scope = id; choose = false })
                        }
                    }
                }
                Row(Modifier.fillMaxWidth()) {
                    listOf("Блоки","Коды КПП","Кадры").forEachIndexed { index,name ->
                        TextButton(onClick = { tab = index; query = "" },modifier = Modifier.weight(1f)) {
                            Text((if (tab == index) "✓ " else "") + name)
                        }
                    }
                }
                if (tab != 2) {
                    OutlinedTextField(query,{ query = it.take(100) },singleLine = true,
                        label = { Text(if (tab == 0) "Блок, MID, PID, номер схемы" else "Eaton · FC, SPN, SID или PID") },
                        modifier = Modifier.fillMaxWidth())
                }
                key(tab,scope,query) {
                    LazyColumn(Modifier.weight(1f),verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (tab == 0) {
                            item { Text("Блоков · ${blocks.size}. Справочные данные без связи с машиной.") }
                            items(blocks) { b -> LegacyBlock(b) }
                        } else if (tab == 1) {
                            val matches = MiniEatonJ1587.search(scope,query)
                            item { Text(if (matches.isEmpty()) "Выберите исполнение Eaton и проверьте фильтр." else
                                "Сопоставлений · ${matches.size}. Обозначение другой шины приведено для сверки.") }
                            items(matches) { link ->
                                Card(Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(12.dp)) {
                                        Text(editions.getValue(link.key).name,style = MaterialTheme.typography.bodySmall)
                                        Text(link.label)
                                        Text(link.pair)
                                        SelectionContainer { Text(link.source(),style = MaterialTheme.typography.bodySmall) }
                                    }
                                }
                            }
                        } else {
                            item {
                                Text("Одна запись на строку. Кадр J1708 с суммой, отдельный запрос, запрос > ответ, связанные секции через + или CAN ID#8 байт DM1/DM2. Ввод не сохраняется.")
                                OutlinedTextField(capture,{ capture = it.take(16385); submitted = false },
                                    label = { Text("Кадры HEX") },maxLines = 6,modifier = Modifier.fillMaxWidth())
                                Row(Modifier.fillMaxWidth(),verticalAlignment = Alignment.CenterVertically) {
                                    Button(onClick = { submitted = true },enabled = capture.isNotBlank()) { Text("Разобрать") }
                                    TextButton(onClick = { capture = ""; submitted = false }) { Text("Очистить") }
                                }
                                if (scope.isEmpty()) Text("Для привязки значений и кодов Eaton выберите исполнение выше.")
                                Text("Пример для Volvo · обороты и давление масла",style = MaterialTheme.typography.bodySmall)
                                SelectionContainer { Text("80 BE 20 1C 64 46 DC") }
                            }
                            items(results) { r ->
                                Card(Modifier.fillMaxWidth()) {
                                    var more by remember(r) { mutableStateOf(false) }
                                    Column(Modifier.padding(12.dp)) {
                                        Text(r.text)
                                        if (r.error) Text(r.origin,color = MaterialTheme.colorScheme.error)
                                        else {
                                            if (r.links.size > 1) Text("Есть несколько соответствий")
                                            r.links.map { it.label }.distinct().forEach { Text(it) }
                                            TextButton(onClick = { more = !more }) {
                                                Text(if (more) "Скрыть" else "Источник и протокол")
                                            }
                                            if (more) {
                                                Text(r.origin)
                                                if (r.links.isNotEmpty()) Text("Для сверки по справочнику")
                                                r.links.forEach { Text(it.pair + " · FC " + it.fc) }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        item { Spacer(Modifier.height(20.dp)) }
                    }
                }
            }
        }
    }
}

@Composable
private fun LegacyBlock(block: MiniJ1587Index.Block) {
    var more by remember(block) { mutableStateOf(false) }
    val edition = block.edition
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp),verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(edition.name,style = MaterialTheme.typography.bodySmall)
            Text("MID ${block.mid} · 0x" + MiniJ1587Index.hex(block.mid) + " · " + block.title)
            TextButton(onClick = { more = !more }) { Text(if (more) "Скрыть" else "Подключение и параметры") }
            if (more) {
                Text(edition.scope)
                Text(edition.pins)
                if (block.note.isNotEmpty()) Text(block.note)
                Text("J1708 · 9600 бит/с. При подключении к потоку приёмник может синхронизироваться после 12 единичных битов подряд. Далее ищут стартовый бит MID. Это правило для линии, не для пауз Bluetooth.",style = MaterialTheme.typography.bodySmall)
                if (block.pids.isEmpty()) Text("Подтверждена роль MID. Набор параметров этого блока неизвестен.")
                else {
                    Text("Показаны поля между MID тестера и суммой, для приёма — начало сообщения. Это не команды CDP+. Возможна передача секциями PID 192.")
                    block.pids.forEach { pid -> Text(MiniJ1587Index.info(block,pid)) }
                }
                Text(edition.source)
                SelectionContainer { Text(edition.url,style = MaterialTheme.typography.bodySmall) }
            }
        }
    }
}
