package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import org.junit.Assert.*
import org.junit.Test

class MiniCaptureInspectionTest {
    private val can=MiniCaptureBinary.read(ByteArrayInputStream(MiniBleWindow.sampleBytes()))!!
    @Test fun canContainerDoesNotIdentifyProtocolOrEcu(){
        val truck=MiniCaptureInspection.inspect(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,can)
        assertTrue(truck.valid)
        assertEquals(listOf(AutocomRecordedFormat.CAN_WINDOW_J1939,AutocomRecordedFormat.CAN_WINDOW_UDS),truck.candidates)
        assertTrue(truck.details.any{it.contains("18FECA03")})
        val trailer=MiniCaptureInspection.inspect(VehicleKind.TRAILER,AutocomRecordedRoute.TRAILER_FRONT,can)
        assertEquals(listOf(AutocomRecordedFormat.CAN_WINDOW_UDS),trailer.candidates)
        assertEquals(listOf(AutocomRecordedFormat.CAN_WINDOW_UDS),
            MiniCaptureInspection.inspect(VehicleKind.TRAILER,AutocomRecordedRoute.TRAILER_SIDE,can).candidates)
    }
    @Test fun invalidContainerNeverSuggestsParser(){
        val bad=can.dropLast(1)
        assertFalse(MiniCaptureInspection.inspect(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,bad).valid)
        assertFalse(MiniCaptureInspection.inspect(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,can.replace("8 0 0 0","8 1 0 0")).valid)
        assertFalse(MiniCaptureInspection.inspect(VehicleKind.TRUCK,AutocomRecordedRoute.TRAILER_FRONT,can).valid)
        assertFalse(MiniCaptureInspection.inspect(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,"5902FF12345608").valid)
    }
    @Test fun klineContainerIsNotAValidatedKwpFrame(){
        val r=MiniCaptureInspection.inspect(VehicleKind.TRAILER,AutocomRecordedRoute.TRAILER_SIDE,MiniBleKline.SAMPLE)
        assertTrue(r.valid);assertEquals(listOf(AutocomRecordedFormat.KWP_PASSIVE),r.candidates)
        assertTrue(MiniCaptureInspection.inspect(VehicleKind.TRAILER,AutocomRecordedRoute.TRAILER_FRONT,MiniBleKline.SAMPLE).candidates.isEmpty())
        val empty=MiniCaptureInspection.inspect(VehicleKind.TRAILER,AutocomRecordedRoute.TRAILER_SIDE,"KLINE1 0 0 0 0")
        assertTrue(empty.valid);assertTrue(empty.candidates.isEmpty())
    }
}
