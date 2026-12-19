package ru.traksos.minidiagnostic

import android.os.SystemClock
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import kotlinx.coroutines.delay

internal data class J1939SnapshotPreview(
    val route: CdpJ1939Route,
    val read: CdpJ1939ParameterRead,
    val reply: CdpJ1939ParameterReply,
    val receivedMs: Long,
    val sample: Int = 0
) {
    companion object {
        private val catalog by lazy {
            TruckSystem.values().flatMap { MiniParameterCatalog.graphs(it) }
                .flatMap { it.channels }.associateBy { it.id }
        }
    }

    fun age(now: Long): String {
        val elapsed = (now - receivedMs).coerceAtLeast(0)
        return if (elapsed < 1000) "только что" else "${elapsed / 1000} с назад"
    }

    fun body(): String = body(false)

    fun body(details: Boolean): String = when (val result = reply) {
        CdpJ1939ParameterReply.Invalid -> "Формат ответа не распознан"
        CdpJ1939ParameterReply.NoData -> "Нет данных"
        CdpJ1939ParameterReply.AdapterError -> "Ошибка адаптера"
        is CdpJ1939ParameterReply.Data -> buildString {
            val format = java.text.DecimalFormat("0.###")
            val shown = if (details) result.readings else result.readings.take(2)
            for (obs in shown) {
                appendLine("Источник 0x" + obs.source.toString(16).uppercase().padStart(2, '0'))
                obs.preciseTorque?.let { appendLine("Уточнённый момент · ${format.format(it)} % (513 + 4154)") }
                for ((id, value) in obs.values) {
                    val field = catalog[id]
                    val number = if (value == null || !value.isFinite()) "недоступно"
                        else (format.format(value) + " " + field?.unit.orEmpty()).trimEnd()
                    appendLine("${field?.title ?: id} · $number")
                    if (details) appendLine(J1939SignalDetail.describe(obs.pgn, id))
                }
            }
            if (!details && result.readings.size > 2) appendLine("Ещё источников в журнале · ${result.readings.size - 2}")
            if (result.unassociatedSources.isNotEmpty())
                appendLine("Без совпадения с DM1 · ${result.unassociatedSources.size}")
            if (result.noDataSegments > 0) appendLine("Пустых сегментов · ${result.noDataSegments}")
        }.trimEnd().ifEmpty { "Нет подтверждённых источников" }
    }
}

@Composable
internal fun J1939SnapshotPanel(rows: List<J1939SnapshotPreview>) {
    if (rows.isEmpty()) return
    var now by remember { mutableStateOf(SystemClock.elapsedRealtime()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(1000)
            now = SystemClock.elapsedRealtime()
        }
    }
    if (rows.last().sample > 0) Text("Серия · ${rows.last().sample} из 5 · ${rows.last().route.label}\nПредварительные значения")
    else Text("Разовый снимок · ${rows.last().route.label}\nПредварительные значения. Повторного опроса нет.")
    for (row in rows.asReversed()) {
        var details by remember(row.route, row.read) { mutableStateOf(false) }
        val body = remember(row, details) { row.body(details) }
        if (row.reply is CdpJ1939ParameterReply.Data && row.reply.readings.isNotEmpty()) {
            TextButton(onClick = { details = !details }) {
                Text(if (details) "Свернуть · PGN ${row.read.pgn}" else "Все источники и формулы · PGN ${row.read.pgn}")
            }
            if (details) Text("Расчёт Mini для J1939. Байты считаются с 1. Недоступные коды не пересчитываются.")
        }
        Text("${row.read.title} · PGN ${row.read.pgn} · ${row.age(now)}\n$body")
    }
}
