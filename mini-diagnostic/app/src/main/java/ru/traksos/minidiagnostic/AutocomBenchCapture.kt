package ru.traksos.minidiagnostic

enum class BenchCaptureTransport { USB, BLUETOOTH, UNKNOWN }
enum class BenchMetaKey(val command: String) {
    DEVICE("*20A"), SERIAL("*200"), FIRMWARE("*201"), VOLTAGE("*203")
}
data class BenchMetaObservation(val key: BenchMetaKey, val value: String, val prefix: Int?)
data class BenchCaptureReview(val transport: BenchCaptureTransport, val observations: List<BenchMetaObservation>,
    val issues: List<String>, val ignored: Int, val rejected: Boolean)

object AutocomBenchCapture {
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
                if (key == BenchMetaKey.DEVICE) {
                    if (frame == "*CDP+") found.add(BenchMetaObservation(key,"CDP+",null))
                    else issues.add("UNEXPECTED_DEVICE")
                    continue
                }
                // Prefix 0 and 1 appear in published captures. Preserve rather than
                // assume a universal status convention.
                val numeric = Regex("^\\*([01]) ([0-9]{1,12})$").matchEntire(frame)
                if (numeric == null) { issues.add("UNEXPECTED_REPLY"); continue }
                val (status,value) = numeric.destructured
                if (key == BenchMetaKey.VOLTAGE && (value.length > 4 || (value.toIntOrNull() ?: -1) !in 0..6000)) {
                    issues.add("VOLTAGE_RANGE")
                    continue
                }
                found.add(BenchMetaObservation(key,value,status.toInt()))
            }
        }
        if (waiting != null) issues.add("MISSING_REPLY")
        return BenchCaptureReview(transport,found.toList(),issues.toList(),ignored,false)
    }
}
