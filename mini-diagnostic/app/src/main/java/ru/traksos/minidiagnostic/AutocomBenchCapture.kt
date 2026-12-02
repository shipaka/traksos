package ru.traksos.minidiagnostic

enum class BenchCaptureTransport { USB, BLUETOOTH, UNKNOWN }
enum class BenchMetaKey(val command: String) {
    DEVICE("*20A"), SERIAL("*200"), FIRMWARE("*201"), VOLTAGE("*203")
}
data class BenchMetaObservation(val key: BenchMetaKey, val value: String, val prefix: Int?)
data class BenchCaptureReview(val transport: BenchCaptureTransport, val observations: List<BenchMetaObservation>,
    val issues: List<String>, val ignored: Int, val rejected: Boolean)

object AutocomBenchCapture {
    private val numericReply = Regex("^\\*([01]) ([0-9]{1,12})$")
    // Exact CR-stripped reply for an already-known request. Prefixes are observations,
    // not universal success/failure flags.
    internal fun parseObservation(key: BenchMetaKey, frame: String): BenchMetaObservation? {
        if (key == BenchMetaKey.DEVICE)
            return if (frame == "*CDP+") BenchMetaObservation(key,"CDP+",null) else null
        // Published USB captures contain both bare numeric and flag-prefixed
        // serial/firmware replies. Accept bare numbers only for these exact requests.
        if (key == BenchMetaKey.SERIAL || key == BenchMetaKey.FIRMWARE) {
            val bare = Regex("^\\*([0-9]{1,12})$").matchEntire(frame)
            if (bare != null) return BenchMetaObservation(key, bare.groupValues[1], null)
        }
        val match = numericReply.matchEntire(frame) ?: return null
        val (status,value) = match.destructured
        if (key == BenchMetaKey.VOLTAGE &&
            (value.length > 4 || (value.toIntOrNull() ?: -1) !in 0..6000)) return null
        return BenchMetaObservation(key,value,status.toInt())
    }
    // Strict manual transcript: one direction + one CR-stripped frame on each line.
    // No serial-port output, command generation, replay, or authenticated identity.
    fun review(input: String, transport: BenchCaptureTransport): BenchCaptureReview {
        if (input.length > 8192) return BenchCaptureReview(transport,emptyList(),listOf("TOO_LARGE"),0,true)
        val lines = input.lineSequence().filter { it.isNotBlank() }.toList()
        if (lines.size > 128) return BenchCaptureReview(transport,emptyList(),listOf("TOO_MANY_LINES"),0,true)
        val found = mutableListOf<BenchMetaObservation>()
        val issues = mutableListOf<String>()
        var ignored = 0
        var waiting: BenchMetaKey? = null
        for (line in lines) {
            val m = Regex("^(TX|RX) (\\*[ -~]{1,63})$").matchEntire(line)
            if (m == null) {
                issues.add("INVALID_LINE")
                waiting = null
                continue
            }
            val (direction, frame) = m.destructured
            if (direction == "TX") {
                if (waiting != null) issues.add("MISSING_REPLY")
                waiting = BenchMetaKey.entries.firstOrNull { it.command == frame }
                if (waiting == null) ignored++
            } else {
                val key = waiting
                waiting = null
                if (key == null) { ignored++; continue }
                val observation = parseObservation(key, frame)
                if (observation != null) found.add(observation)
                else if (key == BenchMetaKey.DEVICE) issues.add("UNEXPECTED_DEVICE")
                else if (key == BenchMetaKey.VOLTAGE && numericReply.matches(frame)) issues.add("VOLTAGE_RANGE")
                else issues.add("UNEXPECTED_REPLY")
            }
        }
        if (waiting != null) issues.add("MISSING_REPLY")
        return BenchCaptureReview(transport,found.toList(),issues.toList(),ignored,false)
    }
}

enum class BenchComparisonOutcome { INCOMPLETE, CONFLICT, MATCHING_OBSERVATIONS }
data class BenchComparison(val outcome: BenchComparisonOutcome, val notes: List<String>)

// Compare metadata-only excerpts, never authenticate a device or authorize ECU traffic.
object AutocomBenchComparison {
    private val required = listOf(BenchMetaKey.DEVICE, BenchMetaKey.SERIAL, BenchMetaKey.FIRMWARE)
    fun compare(usb: BenchCaptureReview, bluetooth: BenchCaptureReview): BenchComparison {
        val notes = mutableListOf<String>()
        var incomplete = false
        var conflict = false
        if (usb.transport != BenchCaptureTransport.USB || bluetooth.transport != BenchCaptureTransport.BLUETOOTH)
            return BenchComparison(BenchComparisonOutcome.INCOMPLETE, listOf("Нужны отдельные записи USB и Bluetooth"))
        for ((label, review) in listOf("USB" to usb, "Bluetooth" to bluetooth)) {
            if (review.rejected || review.issues.isNotEmpty() || review.ignored != 0) {
                incomplete = true
                notes.add("$label: нужны чистые фрагменты обмена метаданными без пропусков")
            }
        }
        for (key in required) {
            val a = usb.observations.filter { it.key == key }.map { it.value }.distinct()
            val b = bluetooth.observations.filter { it.key == key }.map { it.value }.distinct()
            if (a.size > 1 || b.size > 1 || (a.size == 1 && b.size == 1 && a != b)) {
                conflict = true
                notes.add(key.name + ": несовпадение значений")
            } else if (a.isEmpty() || b.isEmpty()) {
                incomplete = true
                notes.add(key.name + ": нет наблюдения в одной или обеих записях")
            } else {
                notes.add(key.name + ": значения совпадают")
                val ap = usb.observations.filter { it.key == key }.map { it.prefix }.toSet()
                val bp = bluetooth.observations.filter { it.key == key }.map { it.prefix }.toSet()
                if (ap != bp || ap.size > 1 || bp.size > 1) {
                    conflict = true
                    notes.add(key.name + ": различаются префиксы ответа")
                }
            }
        }
        return BenchComparison(when {
            conflict -> BenchComparisonOutcome.CONFLICT
            incomplete -> BenchComparisonOutcome.INCOMPLETE
            else -> BenchComparisonOutcome.MATCHING_OBSERVATIONS
        }, notes.toList())
    }
}
