package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckStatusEvidenceTest {
    @Test fun lampFieldsAreIndependentAndScopedToDm1(){
        val dm=TruckJ1939.decode(65226,3,byteArrayOf(0x54,0x1B,1,0,3,1))!!
        val lamps=TruckStatusEvidence.lamps(dm)
        assertEquals(listOf(LampState.ON,LampState.ON,LampState.ON,LampState.OFF),lamps.map{it.state})
        assertEquals(listOf(LampFlash.SLOW,LampFlash.FAST,LampFlash.RESERVED,LampFlash.UNAVAILABLE),lamps.map{it.flash})
        assertTrue(TruckStatusEvidence.lamps(dm.copy(kind=TruckDmKind.PREVIOUS)).isEmpty())
        assertEquals(LampState.UNAVAILABLE,TruckStatusEvidence.lamps(dm.copy(lampBytes=listOf(255,255))).first().state)
    }
    @Test fun udsAvailabilityMaskIsNotFalseStatus(){
        val fields=TruckStatusEvidence.uds(UdsDtcRecord(0x123456,0x89,0x09))
        assertEquals(UdsBitState.SET,fields[UdsStatusFlag.FAILED])
        assertEquals(UdsBitState.SET,fields[UdsStatusFlag.CONFIRMED])
        assertEquals(UdsBitState.UNSUPPORTED,fields[UdsStatusFlag.WARNING_REQUESTED])
        assertEquals(UdsBitState.CLEAR,TruckStatusEvidence.uds(UdsDtcRecord(1,0,255))[UdsStatusFlag.WARNING_REQUESTED])
        assertTrue(TruckStatusEvidence.udsLines(UdsDtcRecord(1,0x80,1)).any{it.contains("неподдерживаемые биты")})
    }
    @Test fun directAndCaptureReviewPreserveEvidence(){
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"54 1B 01 00 03 01 FF FF","3")
        assertTrue(r.details.any{it.contains("Красный STOP")&&it.contains("вкл.")})
        val c=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,"0 18FECA03 54 1B 01 00 03 01 FF FF")
        assertTrue(c.details.any{it.contains("Красный STOP")})
        val u=TruckOfflineReview.decode(TruckOfflineProtocol.UDS,"59020912345689")
        assertTrue(u.details.any{it.contains("Запрос индикатора: не поддерживается")})
        val n=TruckOfflineReview.decode(TruckOfflineProtocol.UDS,"7F1978")
        assertEquals(TruckReviewOutcome.NEGATIVE,n.outcome)
        assertTrue(n.details.any{it.contains("Ответ ожидается")})
        assertTrue(n.researchHints.isEmpty())
    }
}
