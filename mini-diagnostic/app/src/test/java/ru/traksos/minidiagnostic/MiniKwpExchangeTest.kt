package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniKwpExchangeTest {
    @Test fun distinguishesKwpAndUdsNegativeCodes(){
        assertTrue(MiniKwpServices.negative(0x22).contains("порядок"))
        assertTrue(MiniKwpServices.negative(0x23).contains("Процедура"))
        assertTrue(MiniKwpServices.negative(0xA1).contains("изготовителя"))
        assertNull(MiniKwpServices.request(0x19))
    }
    @Test fun headerMatchDoesNotValidatePayload(){
        val e=MiniKwpExchange()
        e.accept("TX",0,listOf(0x1A,1))
        val r=e.accept("RX",1,listOf(0x5A))
        assertEquals(KwpExchangeEvent.MATCHED_HEADER,r.event)
        assertTrue(r.note.contains("содержимое не проверено"))
    }
    @Test fun pendingThenNegative(){
        val e=MiniKwpExchange()
        e.accept("TX",0,listOf(0x18))
        assertEquals(KwpExchangeEvent.PENDING,e.accept("RX",10,listOf(0x7F,0x18,0x78)).event)
        assertEquals(KwpExchangeEvent.NEGATIVE,e.accept("RX",20,listOf(0x7F,0x18,0x11)).event)
        e.finish();assertEquals(0,e.unmatched);assertEquals(1,e.negatives)
    }
    @Test fun delayedResponseNeverAssignedToNewRequest(){
        val e=MiniKwpExchange()
        e.accept("TX",0,listOf(0x21,1))
        assertEquals(KwpExchangeEvent.AMBIGUOUS,e.accept("TX",5000,listOf(0x21,1)).event)
        assertEquals(KwpExchangeEvent.AMBIGUOUS,e.accept("RX",5001,listOf(0x61,1,2)).event)
        assertEquals(0,e.positives)
    }
    @Test fun overlapAndUnknownNeverBecomePositive(){
        val e=MiniKwpExchange()
        e.accept("TX",0,listOf(0x21))
        e.accept("TX",1,listOf(0x21))
        assertEquals(KwpExchangeEvent.AMBIGUOUS,e.accept("RX",2,listOf(0x61)).event)
        assertEquals(0,e.positives)
        val u=MiniKwpExchange()
        assertEquals(KwpExchangeEvent.UNKNOWN,u.accept("TX",0,listOf(0x99)).event)
        u.accept("RX",1,listOf(0xD9))
        assertEquals(setOf("TX 99","RX D9"),u.unknown)
    }
    @Test fun udsIdentityTimeoutDoesNotAcceptLateValue(){
        val r=MiniIdentityTrace.review("0 7E8 TX 22F187\n5000 7E8 TX 22F187\n5001 7E8 RX 62F1874142")
        assertEquals(AutocomRecordedOutcome.PARTIAL,r.outcome)
        assertFalse(r.details.any{it.contains("HEX 4142")})
    }
}
