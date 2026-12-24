package ru.traksos.minidiagnostic

import org.junit.Test

class CdpStoredCoverageDetailTest {
    private val route = CdpJ1939Route.CAN_6_14_250
    private val active = "00 00 FF 6E 00 03 02&03 00 FF 00 00 00 00"

    private fun report(stored: String?, close: String? = "1"): CdpJ1939BenchReport {
        val replies = listOf("1", "2", active, stored, close)
        var i = 0
        val ref = CdpJ1939ReferenceSession.run({ _, _ -> replies[i++] },
            activeDm1Only = true, route = route, includeStored = true)
        check(i == 5)
        check(ref.steps.map { it.command } == listOf("*607", route.initCommand,
            CdpJ1939Envelope.request(CdpEmissionRead.DM1),
            CdpJ1939Envelope.request(CdpEmissionRead.DM2), "*607"))
        return CdpJ1939BenchReport(AutocomDriverReport(emptyList(), emptyList(), null, false),
            ref, null)
    }

    @Test fun noStoredDataDoesNotTurnIntoZeroAndDoesNotChangeDm1Stage() {
        val r = report("#")
        val field = CdpFieldDiagnostic.classify(r, route)
        check(field.stage == CdpFieldStage.DM1_CODES && field.codeCount == 1)
        check(field.message().contains("DM2: нет данных"))
        check(field.message().contains("отсутствие ранее активных ошибок не подтверждено"))
        check(r.reference?.results?.get(CdpEmissionRead.DM2) == CdpJ1939Reply.NoData)
        check(r.reference?.failure == null && r.reference?.closeConfirmed == true)
    }

    @Test fun partialStoredCoverageRetainsCodesAndReportsBothMissingDirections() {
        val r = report("00 00 FF BE 00 00 01 01 00 03 80&0A 00 FF 00 00 00 00&#")
        val message = CdpFieldDiagnostic.classify(r, route).message()
        for (detail in listOf("сегментов без данных: 1", "неполные записи SA 0",
            "нет DM2 от SA 3", "нет DM1 от SA 10")) check(detail in message) { message }
        val dm2 = r.reference?.results?.get(CdpEmissionRead.DM2) as CdpJ1939Reply.Data
        check(dm2.ecus.first().codes.single().spn == 190)
        check(dm2.ecus.first().unresolvedRecords == 1)
        check(r.reference?.failure == null)
    }

    @Test fun completeStoredZeroWithLitCurrentLampIsNotIncomplete() {
        val r = report("03 01 FF 00 00 00 00&00 01 FF 00 00 00 00")
        val outcome = CdpFieldDiagnostic.classify(r, route)
        check(outcome.stage == CdpFieldStage.DM1_CODES)
        check(outcome.detail == null)
    }

    @Test fun timeoutAndMissingCloseRetainIndependentEvidence() {
        val timeout = CdpFieldDiagnostic.classify(report(null), route)
        check(timeout.stage == CdpFieldStage.DM1_PARTIAL)
        check(timeout.message().contains("DM2: подтверждённый ответ не получен"))
        val close = CdpFieldDiagnostic.classify(report("#", null), route)
        check(!close.closeAcknowledged && close.stage == CdpFieldStage.DM1_PARTIAL)
        check("Закрытие сеанса не подтверждено." in close.message())
        check("DM2: нет данных" in close.message())
    }

    @Test fun dm1OnlyDoesNotInventStoredRead() {
        val replies = ArrayDeque(listOf("1", "2", active, "1"))
        val ref = CdpJ1939ReferenceSession.run({ _, _ -> replies.removeFirst() },
            activeDm1Only = true, route = route)
        val r = CdpJ1939BenchReport(AutocomDriverReport(emptyList(), emptyList(), null, false),
            ref, null)
        check(CdpFieldDiagnostic.classify(r, route).detail == null)
        check(ref.results.keys == setOf(CdpEmissionRead.DM1))
    }
}
