package ru.traksos.minidiagnostic

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun MiniRecordedPanel(close: () -> Unit) {
    val resolver = LocalContext.current.contentResolver
    val scope = rememberCoroutineScope()
    var reading by remember { mutableStateOf(false) }
    var report by remember { mutableStateOf<MiniRecordedExchange.Report?>(null) }
    var error by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && !reading) {
            reading = true
            report = null
            error = false
            query = ""
            scope.launch {
                try {
                    report = withContext(Dispatchers.IO) {
                        require(uri.scheme == "content")
                        requireNotNull(resolver.openInputStream(uri)).use { MiniRecordedFile.read(it) }
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    error = true
                } finally {
                    reading = false
                }
            }
        }
    }
    MiniFullscreenDialog("Разбор журнала", close, showConnection = false) {
        Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp)) {
            OutlinedButton(onClick = {
                try { picker.launch(arrayOf("*/*")) }
                catch (_: android.content.ActivityNotFoundException) { error = true }
            }, enabled = !reading, modifier = Modifier.fillMaxWidth()) {
                Text(if (reading) "Читаю запись…" else "Выбрать файл")
            }
            val result = report
            if (result == null) {
                LazyColumn {
                    if (error) item {
                        Text("Файл недоступен, повреждён или формат не поддерживается. Проверьте размер и тип записи.",
                            color = MaterialTheme.colorScheme.error)
                    }
                    item {
                        Text("Откройте ZIP из настроек Mini, autocom.txt или классический PCAP с обменом USB CDP+ (FTDI). До 16 МБ, текст до 6 МБ. PCAPNG не поддерживается.",
                            modifier = Modifier.padding(vertical = 12.dp))
                        Text("Разбор выполняется на телефоне. Команды на адаптер не отправляются. Результат виден до закрытия окна.")
                    }
                }
            } else {
                val visible = remember(result, query) {
                    val words = query.trim().split(Regex("\\s+"))
                    result.rows.filter { row ->
                        val text = "${row.title} ${row.state.label} ${row.detail} ${row.number}"
                        words.all { text.contains(it, ignoreCase = true) }
                    }
                }
                OutlinedTextField(query, { query = it.take(100) }, singleLine = true,
                    modifier = Modifier.fillMaxWidth(), label = { Text("Блок, код или адрес") })
                LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item {
                        Text("${result.source} · показано ${visible.size} из ${result.rows.size}",
                            style = MaterialTheme.typography.titleSmall)
                        Text("Списков · ${result.rows.count { it.state == MiniRecordedExchange.State.LIST }}. " +
                            "Повторные чтения показаны отдельно. Номера указывают на строку или USB-кадр запроса. " +
                            "Вывод относится только к сохранённому ответу. Активность и завершение сеанса проверяйте отдельно.",
                            style = MaterialTheme.typography.bodySmall)
                        if (result.skipped > 0) Text("Отчёт ограничен. Ещё записей · ${result.skipped}.",
                            color = MaterialTheme.colorScheme.error)
                        if (result.rows.isEmpty()) Text("Знакомых ответов и попыток нет. Состояние блоков неизвестно.")
                        else if (visible.isEmpty()) Text("Совпадений нет. Измените поиск.")
                    }
                    items(visible) { row ->
                        OutlinedCard(Modifier.fillMaxWidth()) {
                            SelectionContainer {
                                Column(Modifier.padding(12.dp)) {
                                    Text(row.title, style = MaterialTheme.typography.titleSmall)
                                    Text("${row.state.label} · канал ${row.session} · №${row.number}",
                                        style = MaterialTheme.typography.bodySmall)
                                    Text(row.detail)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
