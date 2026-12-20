package ru.traksos.minidiagnostic

import org.junit.Test

class J1939FaultRowsTest {
    @Test fun allSourcesAndCodesSurviveInBothLists() {
        val sources = (0..15).map { source ->
            val codes = (1..25).map { CdpJ1939DtcCandidate(source * 100 + it, 4, it) }
            CdpJ1939EcuReply(source, listOf(0, 0), codes, 0)
        }
        for (read in listOf(CdpEmissionRead.DM1, CdpEmissionRead.DM2)) {
            val rows = j1939FaultRows(read, CdpJ1939Reply.Data(sources, 0))
            check(rows.count { it.startsWith("ЭБУ ") } == 16)
            check(rows.filter { it.startsWith("SPN ") } == sources.flatMap { source ->
                source.codes.map { "SPN ${it.spn} FMI 4 OC ${it.occurrences} (кандидат)" }
            })
        }
    }

    @Test fun preserveRepeatsAndUnresolvedRecords() {
        val code = CdpJ1939DtcCandidate(123, 7, null)
        val first = CdpJ1939EcuReply(1, emptyList(), listOf(code, code), 0)
        val next = first.copy(codes = emptyList(), unresolvedRecords = 3)
        val rows = j1939FaultRows(CdpEmissionRead.DM1, CdpJ1939Reply.Data(listOf(first, next), 1))
        check(rows.count { it == "SPN 123 FMI 7 OC ? (кандидат)" } == 2)
        check(rows.last() == "ЭБУ 0x01 · записей 0 · неразобранных 3")
    }
}
