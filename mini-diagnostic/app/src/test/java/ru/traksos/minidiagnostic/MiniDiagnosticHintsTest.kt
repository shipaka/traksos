package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDiagnosticHintsTest {
    @Test fun j1939OmitsOccurrenceAndKeepsSourceAndConversion(){
        val dm=TruckJ1939.decode(65226,3,byteArrayOf(0,-1,-99,0,3,1))!!
        assertEquals("SA 3 DM1 9D0003 CM 0",MiniDiagnosticHints.j1939(dm).single().token)
        val repeated=TruckJ1939.decode(65226,3,byteArrayOf(0,-1,-99,0,3,12))!!
        assertEquals(MiniDiagnosticHints.j1939(dm),MiniDiagnosticHints.j1939(repeated))
        val r=AutocomRecordedRouter.review(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,AutocomRecordedFormat.J1939_DM1,"00FF9D000301","3")
        assertEquals(MiniDiagnosticHints.j1939(dm),r.researchHints)
    }
    @Test fun udsAndLegacyTokensAreBounded(){
        assertEquals("DTC 123456 ST 08",MiniDiagnosticHints.uds("12345608")?.token)
        assertNull(MiniDiagnosticHints.uds("1234560800"))
        assertTrue(MiniDiagnosticHints.nrc(0x78).isEmpty())
        assertEquals("NRC 31",MiniDiagnosticHints.nrc(0x31).single().token)
        val table=LegacyTruckCapture.Table(128,listOf(LegacyTruckDtc(160,LegacyIdKind.SID,0,true,null,listOf(160,48))))
        assertEquals("MID 128 DTC A030",MiniDiagnosticHints.j1587(table).single().token)
    }
    @Test fun incompatibleFormatAndMalformedTokenRejected(){
        val k=MiniGapKey(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,AutocomRecordedFormat.J1939_DM1,MiniCaptureOrigin.TRAKSOS,
            MiniGapReason.NO_DICTIONARY,"","","","",MiniGapTokenKind.J1939_RECORD,"SA 3 DM1 9D0003 CM 0")
        assertTrue(MiniGapQueue.valid(k))
        assertFalse(MiniGapQueue.valid(k.copy(token="SA 254 DM1 9D0003 CM 0")))
        assertFalse(MiniGapQueue.valid(k.copy(token="SA 3 DM2 9D0003 CM 0")))
        assertFalse(MiniGapQueue.valid(k.copy(format=AutocomRecordedFormat.UDS)))
    }
}
