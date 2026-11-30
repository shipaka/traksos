package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import org.junit.Assert.*
import org.junit.Test
class MiniCaptureBinaryTest {
    private val record=MiniCanEnvelope.encode(MiniCanFragments.sample)
    @Test fun splitAtEveryBoundary() {
        val bytes=MiniCaptureBinary.header(1)+record
        for(i in 0..bytes.size){
            val r=MiniCaptureBinaryReceiver()
            assertTrue(r.feed(bytes.copyOfRange(0,i)))
            assertTrue(r.feed(bytes.copyOfRange(i,bytes.size)))
            val text=r.finish()!!
            assertEquals(AutocomRecordedOutcome.DECODED,MiniCaptureWindow.review(text,"",true).outcome)
        }
    }
    @Test fun rejectsExtraMissingAndCorruptData() {
        val bytes=MiniCaptureBinary.header(1)+record
        assertNull(MiniCaptureBinary.read(ByteArrayInputStream(bytes+0.toByte())))
        assertNull(MiniCaptureBinary.read(ByteArrayInputStream(bytes.copyOf(bytes.size-1))))
        assertNull(MiniCaptureBinary.read(ByteArrayInputStream(bytes.clone().apply{this[15]=(this[15].toInt() xor 1).toByte()})))
    }
    @Test fun rejectsSequenceAndHeaderFailure() {
        assertNull(MiniCaptureBinary.read(ByteArrayInputStream(MiniCaptureBinary.header(2)+record+record)))
        val h=MiniCaptureBinary.header(1)
        h[3]=1
        val crc=MiniCanEnvelope.crc(h,8);h[8]=crc.toByte();h[9]=(crc ushr 8).toByte()
        assertNull(MiniCaptureBinary.read(ByteArrayInputStream(h+record)))
    }
    @Test fun emptyAndMaxWindow() {
        assertEquals("TCWINDOW1 0 0 0 0",MiniCaptureBinary.read(ByteArrayInputStream(MiniCaptureBinary.header(0))))
        val bytes=MiniCaptureBinary.header(128)+(1..128).fold(byteArrayOf()){a,i->
            a+MiniCanEnvelope.encode(MiniCanFragments.sample.copy(sequence=i.toLong(),millis=i.toLong()))}
        assertEquals(MiniCaptureBinary.MAX_BYTES,bytes.size)
        assertEquals(129,MiniCaptureBinary.read(ByteArrayInputStream(bytes))!!.lines().size)
    }
    @Test fun finishCannotBeReused() {
        val r=MiniCaptureBinaryReceiver()
        assertTrue(r.feed(MiniCaptureBinary.header(0)))
        assertNotNull(r.finish())
        assertNull(r.finish())
        assertFalse(r.feed(record))
    }
}
