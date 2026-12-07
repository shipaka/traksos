package ru.traksos.minidiagnostic

// CDP+ OBD firmware path from diagnosis.dll, EobdWithObdFirmCommunicationService.
// The request uses the adapter's PGN byte order. The firmware owns CAN addressing.
internal object AutocomJ1939Scan {
    fun run(exchange: (String, Long) -> String, progress: (String) -> Unit): MiniBenchResult {
        var stage = "Модель адаптера"
        var closeNeeded = false
        var success = false
        val lines = mutableListOf<String>()
        fun query(label: String, command: String, timeout: Long): String {
            stage = label
            progress((lines + label).joinToString("\n"))
            return exchange(command, timeout)
        }
        try {
            val model = query(stage, "*20A", 3000)
            require(model == "CDP+") { "Ожидался CDP+, получено ${model.take(40)}" }
            val fw = query("Версия прошивки", "*201", 3000)
            val version = AutocomBenchCapture.parseObservation(BenchMetaKey.FIRMWARE, "*$fw")?.value
            require(version in setOf("1622", "3200", "3201")) { "Неизвестная версия ${fw.take(40)}" }
            lines += "CDP+ · прошивка $version"
            fun reset(label: String) {
                val answer = query(label, "*607", 5500)
                check(answer.isNotBlank() && !answer.startsWith("Sub") && !answer.startsWith("!") && answer != "FF") {
                    "Адаптер не подтвердил сброс режима"
                }
            }
            reset("Подготовка адаптера")
            closeNeeded = true
            val init = query("Подключение J1939 · 250 кбит/с", "*65B_6E_250", 3000)
            check(init.trim() == "2") { "Режим J1939 не подтверждён (${init.take(60)})" }
            val reply = query("Чтение активных ошибок DM1", "*608V00_FE_CA", 10000)
            val responses = reply.split('&').map { it.trim() }.filter { it.isNotEmpty() }
            require(responses.isNotEmpty()) { "Пустой ответ" }
            var valid = 0
            for (record in responses) {
                val fields = record.trim('#').trim().split(Regex(" +"))
                val dm = if (fields.size >= 7 && fields.all { it.matches(Regex("[0-9A-Fa-f]{1,2}")) }) {
                    val bytes = fields.drop(1).map { it.toInt(16).toByte() }.toByteArray()
                    TruckJ1939.decode(TruckDmKind.ACTIVE.pgn, fields.first().toInt(16), bytes)
                } else null
                if (dm == null) {
                    lines += "Ответ ЭБУ не распознан: ${record.take(48)}"
                    continue
                }
                valid++
                val ecu = "ЭБУ 0x" + dm.sourceAddress.toString(16).uppercase().padStart(2, '0')
                if (dm.explicitNoCodes) lines += "$ecu · активных ошибок нет"
                for (dtc in dm.codes) {
                    val spn = dtc.spn?.toString() ?: "старый формат"
                    lines += "$ecu · SPN $spn · FMI ${dtc.fmi} · повторов ${dtc.occurrence ?: "—"}"
                }
            }
            check(valid > 0) { "Нет полного ответа DM1" }
            success = valid == responses.size
        } catch (e: Exception) {
            lines += "$stage: ${e.message ?: e.javaClass.simpleName}"
        } finally {
            if (closeNeeded) {
                try {
                    val reply = query("Завершение сеанса", "*607", 5500)
                    check(reply.isNotBlank() && !reply.startsWith("Sub") && !reply.startsWith("!") && reply != "FF")
                } catch (_: Exception) {
                    success = false
                    lines += "Завершение режима адаптером не подтверждено"
                }
            }
        }
        return MiniBenchResult(if (success) MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED, lines.joinToString("\n"))
    }
}

// Exactly one outstanding request; any transport/framing failure invalidates the stream.
// A delayed reply therefore cannot be accepted as the confirmation of a later request.
internal class AutocomAsciiChannel(
    private val port: AutocomMetadataPort, private val now: () -> Long,
    private val pause: (Long) -> Unit, private val active: () -> Boolean
) {
    private var usable = true
    fun exchange(command: String, timeout: Long): String {
        check(usable && active() && port.connected()) { "Канал закрыт" }
        usable = false
        check(port.available() == 0) { "Неожиданные данные перед запросом" }
        port.send((command + "\r").toByteArray(Charsets.US_ASCII))
        val deadline = now() + timeout
        val reply = StringBuilder()
        while (now() < deadline) {
            check(active() && port.connected()) { "Соединение прервано" }
            val count = port.available()
            if (count == 0) { pause(15); continue }
            val chunk = port.receive(minOf(512, count)) ?: error("Канал закрыт")
            for ((index, byte) in chunk.withIndex()) {
                val n = byte.toInt() and 255
                if (n == 13) {
                    check(index == chunk.lastIndex && reply.startsWith("*") && reply.length > 1) { "Некорректная рамка ответа" }
                    usable = true
                    return reply.substring(1).trim()
                }
                check(n in 32..126 && reply.length < 32768) { "Некорректный формат ответа" }
                reply.append(n.toChar())
            }
        }
        error("Истекло время ожидания ответа")
    }
}
