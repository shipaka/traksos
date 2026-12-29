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
    val found = remember(query) { MiniProfileIndex.find(query) }
    val groups = remember(found) { found.groupingBy { it.card.proof }.eachCount() }
    val results = remember(found, filter) { found.filter { filter == null || it.card.proof == filter } }
    MiniFullscreenDialog("Профили блоков", close, showConnection = false) {
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedTextField(query, { query = if (it.length <= 800) it else "Кадр длиннее 800 символов" }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                label = { Text("Блок, адрес, команда, J1587: или KWP:") })
            if (query.trim().substringBefore(':').uppercase() in setOf("J1587", "KWP")) {
                Text("После двоеточия вставьте один HEX-кадр с контрольной суммой. J1587 · один PID 194, 234 или 243 либо адресный запрос. KWP · ответ 5A, 57 или 58 на F0. Поиск только по адресу.",
                    style = MaterialTheme.typography.bodySmall)
            }
            Box {
                TextButton(onClick = { menu = true }) {
                    Text((filter?.label ?: "Все грузовые варианты") + " · " + results.size + " ▾")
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
            if (results.isEmpty()) Text("Совпадений нет. Снимите фильтр или уточните адрес.")
            LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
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
                            if (expanded == r.number) SelectionContainer {
                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    val route = r.connection
                                    Text(r.name, style = MaterialTheme.typography.bodySmall)
                                    if (card.edition.isNotBlank()) Text(card.edition)
                                    if (card.component.isNotBlank()) Text("Для сверки · " + card.component)
                                    Text(route.method, style = MaterialTheme.typography.titleSmall)
                                    Text(route.address)
                                    if (r.context.isNotEmpty()) Text("Запись · " + r.context)
                                    ProfileField("Как подключаться", card.connection)
                                    ProfileField("CDP+ · только для сравнения", card.command)
                                    ProfileField("Идентификация и ошибки", card.identification)
                                    if (card.parameters.isNotEmpty()) ProfileField("Поля J1587 для сверки", card.parameterGuide)
                                    ProfileField("Что проверить", card.missing)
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
