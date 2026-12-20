package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class WwhTruckReportTest {
    private fun read(hex:String)=AutocomTruckReadCore.decode(TruckReadMode.UDS_DTC,hex)
    @Test fun reportsSeparateSeverityAndStatus() {
        val r=read("59 42 33 FF E0 04 80 12 34 56 01 20 FE DC BA 08")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals(2,r.unknownCount)
        assertEquals("594233FFE004801234560120FEDCBA08",r.rawHex)
        assertTrue(r.details[1].contains("123456 · серьёзность 80 · статус 01"))
        assertTrue(r.details[2].contains("FEDCBA · серьёзность 20 · статус 08"))
        assertEquals(TruckReviewOutcome.RECORDS,read("594233FFE0028012345601").outcome)
    }
    @Test fun emptyIsScopedAndBadFramesAreNeverEmpty() {
        assertEquals(TruckReviewOutcome.EMPTY_OBSERVATION,read("594233FFE004").outcome)
        for(hex in listOf("5942","594233FFE0","594233FFE003","594233FFE00480",
            "594233FFE00480123456","594233FFE0040000000000","594233FFE00480123456018012345608"))
            assertEquals(hex,TruckReviewOutcome.INVALID,read(hex).outcome)
        assertEquals(TruckReviewOutcome.RECORDS,read("5902FF12345601").outcome)
        assertEquals(TruckReviewOutcome.NEGATIVE,read("7F1931").outcome)
    }
    @Test fun recordedCanAndFaultCardsAgree() {
        val first="0 18DAF110 10 0B 59 42 33 FF E0 04"
        val last="8 18DAF110 21 80 12 34 56 01"
        val r=TruckIsoTpCapture.review(first+"\n"+last,"18DAF110")
        assertEquals(AutocomRecordedOutcome.DECODED,r.outcome)
        assertTrue(r.details.any{it.contains("123456")})
        assertEquals(AutocomRecordedOutcome.PARTIAL,TruckIsoTpCapture.review(first,"18DAF110").outcome)
        val card=MiniFaultPresentation.route(AutocomRecordedFormat.UDS,"59 42 33 FF E0 04 80 12 34 56 01","").single()
        assertEquals("123456",card.code)
        assertEquals("Активная в записи",card.status)
    }
}
