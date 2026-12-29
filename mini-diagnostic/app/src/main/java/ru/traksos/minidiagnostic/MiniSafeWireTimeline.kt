package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction

// Shareable timeline: never serialize arbitrary tokens, paths, wall times,
// file names, payloads, ECU identifiers or free-form diagnostic detail.
internal object MiniSafeWireTimeline {
    const val HEADER = "session,mode,elapsed_ms,kind,category,bytes\n"
    private val events = setOf(
        "SPP_CONNECTED", "SPP_DISCONNECTED", "TX_FAILED", "SPP_REUSED", "SPP_RETAINED",
        "FIELD_CONNECTION_CHECK", "FIELD_NO_DATA", "FIELD_CLOSE_OK", "FIELD_ID_REPLY",
        "DISCOVERY_CANCELLED", "DISCOVERY_CANCEL_UNCONFIRMED",
        "DISCOVERY_CANCEL_PERMISSION_MISSING", "RX_CAPTURE_LIMIT", "TX_OK",
        "WABCO_TEBS_CONNECT", "KNORR_TEBS_READ", "SCANIA_S6_READ",
        "MP3_PRECHECK", "MP3_CHECK_ONLY", "MP3_IDENTITY_ONLY",
        "J1939_DM2_OPT_IN", "J1939_DM1_ONLY", "J1939_PARAMETER_SNAPSHOT_OPT_IN",
        "J1939_FULL_STANDARD", "J1939_EXTENDED_66", "J1939_ALL_INIT_REJECTED",
        "J1939_APP_RESUMED", "J1939_APP_BACKGROUND_CONTINUE"
    )
    private val outcomes = setOf("FAILED", "CANCELLED", "LINK_LOST",
        "BLUETOOTH_UNAVAILABLE", "NOT_ATTEMPTED", "SPP_CONNECTED", "SPP_PASSIVE",
        "SERVICE_STOPPED", "USER_DISCONNECTED", "TASK_REMOVED", "TIMEOUT",
        "NO_RESPONSE", "NO_DATA", "SPP_NO_ECU_DATA", "COMPLETE", "PARTIAL")
    // Recorded progress only. Do not copy address, DTC or arbitrary suffixes.
    private val scaniaEvents = setOf(
        "S6_COMPLETE", "S6_PARTIAL", "S6_INTERRUPTED", "S6_STOP_NO_FRAME",
        "S6_STOP_NOT_IDLE", "S6_STOP_UNEXPECTED_REPLY", "S6_STOP_IO_ERROR", "S6_STOP_INTERRUPTED"
    )
    private val scaniaNoData = Regex("S6_[0-9A-F]{2}_ADAPTER_NO_DATA_255")
    private fun category(mode: String, body: String): String = when {
        body in events -> body
        mode == "scaniaS6" && body in scaniaEvents -> body
        mode == "scaniaS6" && scaniaNoData.matches(body) -> "S6_ADAPTER_NO_DATA_255"
        body.startsWith("J1939_SNAPSHOT_V1 ") -> "J1939_SNAPSHOT"
        body.startsWith("J1939_ROUTE_") -> "J1939_ROUTE"
        body.startsWith("J1939_RESULT_") -> "J1939_RESULT"
        body.startsWith("J1939_FAILURE_") -> "J1939_FAILURE"
        body.startsWith("BT_HEALTH_") -> "BT_HEALTH"
        body.startsWith("J1939_SKIPPED_") -> "J1939_SKIPPED"
        body.startsWith("J1939_CANDIDATE_") -> "J1939_CANDIDATE"
        body.startsWith("CAN_NOT_ATTEMPTED_") -> "CAN_NOT_ATTEMPTED"
        body.startsWith("SELECTED_MP3_") -> "SELECTED_MP3"
        body.startsWith("KNORR_RECORD_") -> "KNORR_RECORD"
        body.startsWith("WABCO_") -> "WABCO_EVENT"
        body.startsWith("KNORR_") -> "KNORR_EVENT"
        else -> "OTHER_EVENT"
    }
    private fun unreadable(session: Int) = "$session,,,STATUS,UNREADABLE,\n"
    fun render(session: Int, lines: List<String>): String {
        // Reuse the canonical parser to reject malformed transport records,
        // impossible blocked-session traffic and torn terminal records.
        val parsed = AutocomJournalStats.parse(lines.asSequence()) ?: return unreadable(session)
        val mode = parsed.mode
        return buildString {
            append("$session,$mode,0,STATUS,START,\n")
            for (line in lines.drop(1)) {
                val parts = line.split(' ', limit = 3)
                val elapsed = parts[0].toLong()
                val kind = parts[1]
                val body = parts[2]
                when (kind) {
                    "RX", "TX_ATTEMPT" ->
                        append("$session,$mode,$elapsed,$kind,,${(body.length + 1) / 3}\n")
                    "EVENT" -> append("$session,$mode,$elapsed,EVENT,${category(mode, body)},\n")
                    "END" -> {
                        val outcome = parsed.outcome?.takeIf { it in outcomes } ?: "OTHER_OUTCOME"
                        val safe = when {
                            parsed.journalLimitReached -> "JOURNAL_LIMIT"
                            parsed.closeUnconfirmed -> "SPP_CLOSE_UNCONFIRMED"
                            else -> outcome
                        }
                        append("$session,$mode,$elapsed,END,$safe,\n")
                    }
                }
            }
            if (parsed.incomplete) append("$session,$mode,,STATUS,INCOMPLETE,\n")
        }
    }
    private fun read(file: File): List<String> {
        val out = ByteArrayOutputStream()
        file.inputStream().use { input ->
            val buffer = ByteArray(8192)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                check(out.size() + n <= AutocomLocalJournal.MAX_BYTES)
                out.write(buffer, 0, n)
            }
        }
        val raw = out.toByteArray()
        check(raw.lastOrNull() == 10.toByte())
        val decoded = Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(raw)).toString()
        return decoded.dropLast(1).split('\n')
    }
    fun write(output: OutputStream, files: List<File>) {
        output.write(HEADER.toByteArray(Charsets.UTF_8))
        files.forEachIndexed { index, file ->
            val row = runCatching { render(index + 1, read(file)) }
                .getOrElse { unreadable(index + 1) }
            output.write(row.toByteArray(Charsets.UTF_8))
        }
    }
}
