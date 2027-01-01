package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

// No adapter dependency. Temporary entered data stays only in this dialog.
@Composable
internal fun MiniOemEvidenceDialog(onClose: () -> Unit) {
    var query by remember { mutableStateOf("") }
    var group by remember { mutableStateOf("") }
    var menu by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf<MiniOemEvidence.Row?>(null) }
    val matches = remember(query, group) { MiniOemEvidence.search(query, group) }
    val back = { if (selected == null) onClose() else selected = null }
    Dialog(onDismissRequest = back, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().systemBarsPadding().imePadding().padding(horizontal = 16.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Text("Протоколы и адреса", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                    TextButton(onClick = back) { Text(if (selected == null) "Закрыть" else "Назад") }
                }
                val choice = selected
                if (choice == null) {
                    MiniJ1587Entry()
                    ScaniaBwsEntry()
                    Box {
                        OutlinedButton(onClick = { menu = true }, modifier = Modifier.fillMaxWidth()) {
                            Text(MiniOemEvidence.profiles[group]?.title ?: "Все исполнения")
                        }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(text = { Text("Все исполнения") }, onClick = { group = ""; menu = false })
                            MiniOemEvidence.profiles.forEach { (key, p) ->
                                DropdownMenuItem(text = { Text(p.title) }, onClick = { group = key; menu = false })
                            }
                        }
                    }
                    OutlinedTextField(value = query, onValueChange = { query = it.take(100) },
                        label = { Text("Модель, код, SA или CAN ID") }, singleLine = true,
                        modifier = Modifier.fillMaxWidth(), trailingIcon = {
                            if (query.isNotEmpty()) TextButton(onClick = { query = "" }) { Text("Сброс") }
                        })
                    Text("Найдено ${matches.size} · без передачи на машину", Modifier.padding(vertical = 8.dp))
                    key(group, query) {
                        LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (matches.isEmpty()) item { Text("Проверьте исполнение. Примеры поиска — F001, 18FECAD1, SA 209, 1A 92.") }
                            items(matches) { r ->
                                OutlinedButton(onClick = { selected = r }, modifier = Modifier.fillMaxWidth(),
                                    shape = MaterialTheme.shapes.medium) {
                                    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                                        Text(r.profile.title, style = MaterialTheme.typography.bodySmall)
                                        Text(r.label, fontWeight = FontWeight.Bold)
                                        Text(r.name, style = MaterialTheme.typography.bodyMedium)
                                    }
                                }
                            }
                        }
                    }
                } else EvidenceDetail(choice)
            }
        }
    }
}

@Composable
private fun EvidenceDetail(row: MiniOemEvidence.Row) {
    var payload by remember(row) { mutableStateOf("") }
    val review = remember(row, payload) { if (payload.isBlank()) null else MiniOemEvidence.review(row, payload) }
    val p = row.profile
    LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item { Text(p.title, fontWeight = FontWeight.Bold) }
        item { Text(row.name, style = MaterialTheme.typography.titleMedium) }
        item { SelectionContainer { Text(row.label, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary) } }
        item { Text(p.format) }
        if (row.hint.isNotEmpty()) item { Text(row.hint) }
        if (row.tx.isNotEmpty()) {
            item {
                Text("Сверка готового ответа без CAN ID, длины и байтов транспорта. Ввод не сохраняется.")
                OutlinedTextField(value = payload, onValueChange = { payload = it.take(12289) },
                    label = { Text("Ответ ЭБУ, HEX") }, maxLines = 4, modifier = Modifier.fillMaxWidth())
            }
            if (review != null) {
                item { Text(review.text, fontWeight = FontWeight.Bold) }
                items(review.faults) { fault ->
                    var expanded by remember { mutableStateOf(false) }
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp)) {
                            Text(fault.code + " · " + fault.state)
                            Text(fault.detail)
                            TextButton(onClick = { expanded = !expanded }) { Text(if (expanded) "Скрыть" else "Источник ошибки") }
                            if (expanded) Text(fault.origin + " · " + row.tx +
                                if (fault.lampConfigured) " · индикация предусмотрена" else " · индикация не предусмотрена")
                        }
                    }
                }
            }
        }
        item { Text(p.note) }
        item { Text("Справочный формат. Профиль CDP+ и работа на автомобиле не подтверждены.") }
        item { SelectionContainer { Text(p.ref + "\n" + p.url, style = MaterialTheme.typography.bodySmall) } }
        item { Spacer(Modifier.height(20.dp)) }
    }
}
