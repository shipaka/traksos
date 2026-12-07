package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJ1939SourceSummaryTest {
    @Test fun repeatedObservationsAreCountedSeparatelyFromUniqueCodes(){
        val input="""0 18FECA00 00 FF 9D 00 03 01 FF FF
1 18FECA03 00 FF 9D 00 03 01 FF FF
2 18FECA00 00 FF 9D 00 03 02 FF FF
3 18FECB00 00 FF 9D 00 03 01 FF FF
4 18FECA00 00 00 00 00 00 00 FF FF"""
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,input)
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        val a=r.details.indexOf("Источник SA 0 — модель ЭБУ не подтверждена")
        val b=r.details.indexOf("Источник SA 3 — модель ЭБУ не подтверждена")
        assertTrue(a>=0 && b>a)
        assertTrue(r.details[a+1].contains("DM1: сообщений 3, различных наблюдаемых кодов 1"))
        assertTrue(r.details[a+1].contains("DM2: сообщений 1, различных наблюдаемых кодов 1"))
        assertTrue(r.details[b+1].contains("DM1: сообщений 1, различных наблюдаемых кодов 1"))
        assertTrue(r.details.subList(a,b).any{it.contains("Текущее состояние не установлено")})
        assertFalse(r.details.drop(b).any{it.contains("Текущее состояние не установлено")})
        assertEquals(input,r.rawCapture)
    }

    @Test fun changingNonemptyHistoricalListsAreExplicit(){
        val input="0 18FECB03 00 FF 9D 00 03 01 FF FF\n1 18FECB03 00 FF A0 00 04 01 FF FF"
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,input)
        assertTrue(r.details.any{it.contains("DM2: сообщений 2, различных наблюдаемых кодов 2")})
        assertTrue(r.details.any{it.contains("история не является единым снимком")})
    }

    @Test fun cannotClaimInvalidatesEarlierNameWithoutDiscardingFaultData(){
        val input="0 18EEFF03 01 00 60 24 11 05 08 91\n"+
            "1 18FECA03 00 FF 9D 00 03 01 FF FF\n"+
            "2 18EEFFFE 01 00 60 24 11 05 08 91"
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,input)
        val inventory=TruckJ1939Inventory.review(input)
        assertEquals(TruckReviewOutcome.PARTIAL,r.outcome)
        assertEquals(AutocomRecordedOutcome.PARTIAL,inventory.outcome)
        assertTrue(r.details.any{it.contains("SPN 157")})
        assertTrue(inventory.details.any{it.contains("Неоднозначный NAME")})
        assertFalse(inventory.details.any{it.contains("Код производителя")})
    }
}
