package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TrailerOfflineCanImportTest {
    private val routes=listOf(AutocomRecordedRoute.TRAILER_FRONT,AutocomRecordedRoute.TRAILER_DIRECT)
    private val formats=listOf(AutocomRecordedFormat.UDS_ISOTP,AutocomRecordedFormat.CAN_ENVELOPE_UDS,AutocomRecordedFormat.CAN_WINDOW_UDS)
    private fun hex(r:MiniCanRecord)=MiniCanEnvelope.encode(r).joinToString(""){String.format(java.util.Locale.ROOT,"%02X",it.toInt() and 255)}
    private val sample=MiniCanRecord(1,10,0x7E8,false,listOf(7,0x59,2,255,0x12,0x34,0x56,1))
    private fun input(format:AutocomRecordedFormat)=when(format){
        AutocomRecordedFormat.UDS_ISOTP -> "10 7E8 07 59 02 FF 12 34 56 01"
        AutocomRecordedFormat.CAN_ENVELOPE_UDS -> hex(sample)
        else -> "TCWINDOW1 1 0 0 0\n"+hex(sample)
    }
    @Test fun explicitOfflineFormatsAndGapJournal(){
        for(route in routes) for(format in formats){
            val result=AutocomRecordedRouter.review(VehicleKind.TRAILER,route,format,input(format),"7E8")
            assertEquals(AutocomRecordedOutcome.DECODED,result.outcome)
            val hint=result.researchHints.single()
            assertEquals("DTC 123456 ST 01",hint.token)
            val key=MiniGapKey(VehicleKind.TRAILER,route,format,MiniCaptureOrigin.TRAKSOS,
                MiniGapReason.UNKNOWN_CODE,"","","","",hint.kind,hint.token)
            assertTrue(MiniGapQueue.valid(key))
            assertNotNull(MiniGapQueue.add(emptyList(),key,10))
            val history=MiniReportHistory.create("test",10,VehicleKind.TRAILER,route,format,
                MiniCaptureOrigin.TRAKSOS,input(format),"7E8")
            assertTrue(MiniReportHistory.valid(history))
        }
    }
    @Test fun routeAddressAndLossGuards(){
        for(format in formats){
            for(route in listOf(AutocomRecordedRoute.TRAILER_SIDE,AutocomRecordedRoute.TRAILER_UNKNOWN))
                assertEquals(AutocomRecordedOutcome.REJECTED,AutocomRecordedRouter.review(VehicleKind.TRAILER,route,format,input(format),"7E8").outcome)
            for(route in routes){
                assertEquals(AutocomRecordedOutcome.REJECTED,AutocomRecordedRouter.review(VehicleKind.TRAILER,route,format,input(format),"").outcome)
                assertEquals(AutocomRecordedOutcome.UNRECOGNIZED,AutocomRecordedRouter.review(VehicleKind.TRAILER,route,format,input(format),"7E9").outcome)
                assertFalse(AutocomRecordedRouter.formats(route).contains(AutocomRecordedFormat.J1939_DM1))
            }
        }
        for(route in routes) assertEquals(AutocomRecordedOutcome.REJECTED,
            AutocomRecordedRouter.review(VehicleKind.TRAILER,route,AutocomRecordedFormat.CAN_WINDOW_UDS,
                "TCWINDOW1 1 1 0 0\n"+hex(sample),"7E8").outcome)
    }
}
