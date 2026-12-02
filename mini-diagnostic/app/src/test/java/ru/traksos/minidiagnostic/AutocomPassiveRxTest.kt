package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomPassiveRxTest {
    @Test fun fragmentedFramesAreCountedOnlyWhenComplete() {
        val rx = AutocomPassiveRx()
        rx.accept("*CD".toByteArray())
        assertEquals(PassiveRxSummary(3,0,false),rx.summary())
        rx.accept("P+\r*0 1362\r".toByteArray())
        assertEquals(2,rx.summary().candidateFrames)
        assertFalse(rx.summary().limitReached)
    }
    @Test fun noBytesDoesNotMeanNoFaults() {
        assertEquals(PassiveRxSummary(0,0,false),AutocomPassiveRx().summary())
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun malformedBytesAndReadBufferTailAreIgnoredAsFrames() {
        val rx = AutocomPassiveRx()
        rx.accept(byteArrayOf(42,0,13))
        rx.accept("*CDP+\r*CDP+\r".toByteArray(),6)
        assertEquals(PassiveRxSummary(9,1,false),rx.summary())
    }
    @Test fun capIsStrictEvenForLargeOrRepeatedChunks() {
        val rx = AutocomPassiveRx()
        rx.accept(ByteArray(5000){65})
        rx.accept("*CDP+\r".toByteArray())
        assertEquals(PassiveRxSummary(4096,0,true),rx.summary())
        assertEquals(0,rx.remaining)
    }
    @Test fun unterminatedFrameAtLimitIsNotCounted() {
        val rx = AutocomPassiveRx()
        rx.accept(ByteArray(4093){13})
        rx.accept("*CDP+\r".toByteArray())
        assertEquals(PassiveRxSummary(4096,0,true),rx.summary())
    }
}
