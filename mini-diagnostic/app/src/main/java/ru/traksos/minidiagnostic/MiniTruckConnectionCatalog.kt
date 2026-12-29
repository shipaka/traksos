package ru.traksos.minidiagnostic

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp

/** Browse documentation for the exact labels in the truck picker.
 * A document year is not a model year or permission to send a request. */
internal object MiniTruckConnectionCatalog {
    data class Entry(
        val make: String,
        val model: String,
        val connections: List<KwpVehicleRouteReference.Edition>,
        val evidence: List<MiniJ1939CivilReference.Evidence>
    ) {
        val hasSources get() = connections.isNotEmpty() || evidence.isNotEmpty()
        val title get() = "$make · $model"
    }

    private fun referenceMake(make: String) = when (make) {
        "IVECO" -> "Iveco"
        "Renault Trucks" -> "Renault"
        "Shacman" -> "SHACMAN"
        else -> make
    }

    val entries: List<Entry> by lazy {
        val connectorIndex = KwpVehicleRouteReference.editions.groupBy { it.make }
        val evidenceIndex = MiniJ1939CivilReference.entries.groupBy { it.make }
        TruckCatalog.candidates.flatMap { truck ->
            val candidates = connectorIndex[referenceMake(truck.maker)].orEmpty()
            val evidence = evidenceIndex[truck.maker].orEmpty()
            truck.families.map { model ->
                Entry(truck.maker, model,
                    candidates.filter { it.models.any { alias -> alias.equals(model, ignoreCase = true) } },
                    evidence.filter { it.models.any { alias -> alias.equals(model, ignoreCase = true) } })
            }
        }
    }

    fun find(make: String?, model: String?): Entry? =
        entries.firstOrNull { it.make == make && it.model == model }

    fun search(query: String): List<Entry> {
        val words = query.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        return entries.filter { entry -> words.all { entry.title.contains(it, ignoreCase = true) } }
    }

    fun describe(bus: KwpVehicleRouteReference.Bus): String {
        val speed = bus.bitrateKbps?.let { "$it кбит/с" } ?: "скорость не указана"
        return "${bus.kind.name} · ${bus.pinA}/${bus.pinB} · $speed · ${bus.label}"
    }
}

@Composable
internal fun MiniTruckConnectionCatalogDialog(make: String?, model: String?, onClose: () -> Unit) {
    var selection by remember(make, model) { mutableStateOf(MiniTruckConnectionCatalog.find(make, model)) }
    var query by remember { mutableStateOf("") }
    val all = MiniTruckConnectionCatalog.entries
    val entries = remember(query) { MiniTruckConnectionCatalog.search(query) }
    val linked = remember(all) { all.count { it.hasSources } }
    val uriHandler = LocalUriHandler.current
    val selected = selection
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(selected?.title ?: "Подключения грузовиков") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (selected == null) {
                    Text("Моделей с источниками: $linked из ${all.size}",
                        style = MaterialTheme.typography.bodySmall)
                    OutlinedTextField(
                        value = query, onValueChange = { query = it.take(100) },
                        label = { Text("Марка или модель") }, singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    LazyColumn(Modifier.heightIn(max = 350.dp)) {
                        if (entries.isEmpty()) item { Text("Модели не найдены") }
                        items(entries) { entry ->
                            OutlinedButton(onClick = { selection = entry }, modifier = Modifier.fillMaxWidth()) {
                                Text(entry.title + "\n" + (if (entry.hasSources) "Есть документация" else "Нет схемы в базе"))
                            }
                        }
                    }
                } else {
                    Text("Сверьте разъём, комплектацию и год по источнику.",
                        style = MaterialTheme.typography.bodySmall)
                    LazyColumn(Modifier.heightIn(max = 380.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                        if (!selected.hasSources) item {
                            Text("Для этой модели пока нет привязанной документации по подключению.")
                        }
                        items(selected.connections) { connection ->
                            Column {
                                Text(connection.connector, style = MaterialTheme.typography.titleSmall)
                                val sourceType = when (connection.level) {
                                    KwpVehicleRouteReference.SourceLevel.OEM_REFERENCE -> "Документация производителя"
                                    KwpVehicleRouteReference.SourceLevel.SCANNER_REFERENCE -> "Справочник диагностического прибора"
                                    KwpVehicleRouteReference.SourceLevel.SECONDARY_CONFLICTING -> "Вторичные источники расходятся"
                                    KwpVehicleRouteReference.SourceLevel.SECONDARY_UNCONFIRMED -> "Вторичный источник требует проверки"
                                }
                                Text("$sourceType · документ ${connection.sourceYear}",
                                    style = MaterialTheme.typography.bodySmall)
                                Text(connection.scope)
                                connection.buses.forEach { Text(MiniTruckConnectionCatalog.describe(it)) }
                                connection.lines.forEach { Text("Контакт ${it.pin} · ${it.name}") }
                                Text(connection.excluded, style = MaterialTheme.typography.bodySmall)
                                TextButton(onClick = { runCatching { uriHandler.openUri(connection.source) } }) {
                                    Text("Источник схемы")
                                }
                            }
                        }
                        items(selected.evidence) { record ->
                            Column {
                                Text(record.configuration, style = MaterialTheme.typography.titleSmall)
                                Text(record.period)
                                Text(record.finding)
                                Text(record.limitation, style = MaterialTheme.typography.bodySmall)
                                record.sources.forEachIndexed { index, source ->
                                    TextButton(onClick = { runCatching { uriHandler.openUri(source) } }) {
                                        Text(if (record.sources.size == 1) "Источник" else "Источник ${index + 1}")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("Закрыть") } },
        dismissButton = {
            if (selected != null) TextButton(onClick = { selection = null }) { Text("Все модели") }
        }
    )
}
