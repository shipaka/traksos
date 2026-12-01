package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniBenchCaptureReviewTest {
    private val key=ByteArray(32){it.toByte()}
    private fun can()=MiniAuthenticatedCapture.seal(key,MiniCaptureKind.CAN,1)
    private fun kline()=MiniAuthenticatedCapture.seal(key,MiniCaptureKind.KLINE,2)
    @Test fun onlyCompletePairProducesEphemeralReport(){
        val stage=MiniBenchCaptureReview()
        assertTrue(stage.record(MiniCaptureKind.CAN,can()))
        assertNull(stage.finish())
        assertFalse(stage.record(MiniCaptureKind.KLINE,kline()))
        assertTrue(stage.record(MiniCaptureKind.CAN,can()))
        assertTrue(stage.record(MiniCaptureKind.KLINE,kline()))
        val report=stage.finish()!!
        assertEquals(2,report.sections.size)
        assertTrue(report.sections[0].lines.any{it.contains("Кадров: 8")})
        assertTrue(report.sections[0].lines.any{it.contains("SPN")})
        assertTrue(report.sections[1].lines.any{it.contains("Кадров KWP: 2")})
        assertNull(stage.finish())
    }
    @Test fun invalidOrderOrContentClearsStagedData(){
        val stage=MiniBenchCaptureReview()
        assertTrue(stage.record(MiniCaptureKind.CAN,can()))
        assertFalse(stage.record(MiniCaptureKind.CAN,can()))
        assertFalse(stage.record(MiniCaptureKind.KLINE,kline()))
        assertTrue(stage.record(MiniCaptureKind.CAN,can()))
        val bad=kline().also{it[10]=0}
        assertFalse(stage.record(MiniCaptureKind.KLINE,bad))
        assertNull(stage.finish())
    }
}
