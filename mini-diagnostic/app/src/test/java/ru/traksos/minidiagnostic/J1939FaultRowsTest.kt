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
        check(rows.last() == "ЭБУ 0x01 · неполный ответ · отсутствие ошибок не подтверждено · неразобранных 3")
    }

    private fun data(raw: String) = CdpJ1939Envelope.parseLogical(raw) as CdpJ1939Reply.Data

    @Test fun noFalseZeroForIncompleteResponses() {
        for (read in listOf(CdpEmissionRead.DM1, CdpEmissionRead.DM2)) {
            for (raw in listOf("00 FF", "00 FF FF FF FF FF",
                "00 FF 01 00 03 80", "00 FF 00 00 00 00 00 00 00 00")) {
                val line = j1939FaultRows(read, data("0A $raw")).first()
                check("отсутствие ошибок не подтверждено" in line && "нулевая" !in line)
            }
            val zero = data("0A 00 FF 00 00 00 00 FF FF")
            val line = j1939FaultRows(read, zero).first()
            check("нулевая запись" in line && ("ранее" in line) == (read == CdpEmissionRead.DM2))
            check("нулевая" !in j1939FaultRows(read, zero, false).first())
        }
    }

    @Test fun currentLampDoesNotInvalidateStoredZeroButNeverClearsActiveMemory() {
        for (shift in 0..6 step 2) {
            val lamp = (1 shl shift).toString(16).padStart(2, '0')
            val zero = data("0A $lamp FF 00 00 00 00 FF FF")
            check("отсутствие ошибок не подтверждено" in j1939FaultRows(CdpEmissionRead.DM1, zero).first())
            check("нулевая запись ранее активных ошибок" in j1939FaultRows(CdpEmissionRead.DM2, zero).first())
            check("нулевая" !in j1939FaultRows(CdpEmissionRead.DM2, zero, false).first())
        }
    }

    @Test fun partialSourceKeepsGoodCodesAndZeroBelongsToOneSource() {
        val reply = data("00 00 FF 6E 00 03 02 01 00 03 80&FD 00 FF 00 00 00 00&#")
        val rows = j1939FaultRows(CdpEmissionRead.DM1, reply)
        check(rows.first().contains("список неполный") && "неразобранных 1" in rows.first())
        check(rows.any { it.startsWith("SPN 110 FMI 3 OC 2") })
        check(rows.single { "нулевая" in it }.startsWith("ЭБУ 0xFD"))
    }

    @Test fun coverageUsesOneRouteAndDoesNotInventMissingSources() {
        val first = data("00 00 FF&03 00 FF")
        val second = data("03 00 FF&0A 00 FF")
        val gaps = j1939SourceCoverage(first,second)
        check(gaps[0].endsWith("DM2 нет данных от SA 0x00"))
        check(gaps[1].endsWith("DM1 нет данных от SA 0x0A"))
        check(gaps.none { "0x03" in it })
        check(j1939SourceCoverage(first,data("03 00 FF&00 00 FF")).isEmpty())
        for (none in listOf(null,CdpJ1939Reply.Invalid,CdpJ1939Reply.NoData,CdpJ1939Reply.AdapterError)) {
            check(j1939SourceCoverage(first,none).first().endsWith("0x00, 0x03"))
            check(j1939SourceCoverage(none,none).isEmpty())
        }
    }
    @Test fun codeCountSurvivesUnconfirmedClosureButIsMarked(){
        val reply=data("0A 00 FF 6E 00 03 02")
        for(read in listOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2)){
            val lines=j1939FaultRows(read,reply,false)
            check(lines.first().contains("распознано кодов 1 · сеанс не подтверждён"))
            check(lines.any{it.startsWith("SPN 110 FMI 3 OC 2")})
        }
    }
    @Test fun genericLiveReportShowsSameReferenceForDm1AndDm2WithoutLosingRawOrder() {
        val codes=listOf(CdpJ1939DtcCandidate(100,5,2),CdpJ1939DtcCandidate(500000,20,null),
            CdpJ1939DtcCandidate(516096,21,1),CdpJ1939DtcCandidate(520192,22,3),
            CdpJ1939DtcCandidate(0,3,1),CdpJ1939DtcCandidate(524287,31,1),
            CdpJ1939DtcCandidate(100,5,2))
        val reply=CdpJ1939Reply.Data(listOf(CdpJ1939EcuReply(1,emptyList(),codes,0)),0)
        for (read in listOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2)) {
            val rows=j1939FaultRows(read,reply,false)
            check(rows.first().contains("сеанс не подтверждён"))
            val raw=rows.filter{it.startsWith("SPN ")}
            check(raw==codes.map{"SPN ${it.spn} FMI ${it.fmi} OC ${it.occurrences?:"?"} (кандидат)"})
            val help=rows.filter{it.startsWith("Справка SPN/FMI (не диагноз):")}
            check(help.size==codes.size)
            for ((code, line) in codes.zip(help)) {
                val card=MiniFaultPresentation.j1939(code.spn,code.fmi)
                check(card.title in line && card.meaning in line)
            }
            check(help[0].contains("масла") && help[0].contains("обрыв"))
            check(help[1].contains("общем справочнике") && help[1].contains("редакция SAE для ЭБУ неизвестна"))
            check(help[2].contains("может быть фирменным"))
            check(help[3].contains("производителя ЭБУ") && help[3].contains("Зарезервировано SAE"))
            check(help[4].contains("SPN 0") && help[5].contains("SPN недоступен"))
            check(help.last()==help.first())
            for ((candidate, note) in raw.zip(help)) {
                // Adjacent raw/reference pair, including repeated candidates.
                check(rows.windowed(2).any{it[0]==candidate&&it[1]==note})
            }
        }
    }
    @Test fun zeroAndPartialRecordsDoNotInventReferenceRows() {
        for(read in listOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2)) {
            val zero=j1939FaultRows(read,data("0A 00 FF 00 00 00 00 FF FF"))
            check(zero.none{it.startsWith("Справка SPN/FMI")})
            val partial=j1939FaultRows(read,data("0A 00 FF 01 00 03 80"))
            check(partial.none{it.startsWith("Справка SPN/FMI")})
            check(partial.first().contains("отсутствие ошибок не подтверждено"))
        }
    }
}
