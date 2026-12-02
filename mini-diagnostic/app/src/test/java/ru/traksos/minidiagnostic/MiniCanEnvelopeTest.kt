package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
class MiniCanEnvelopeTest {
    private val sample=MiniCanRecord(1,10,0x18FECA03,true,listOf(0,255,157,0,3,1,255,255))
    private fun hex(r:MiniCanRecord)=MiniCanEnvelope.encode(r).joinToString(""){String.format("%02X",it.toInt() and 255)}
    @Test fun goldenVectorSharedWithFirmware() {
        assertEquals("544301010800010000000A00000003CAFE1800FF9D000301FFFF4BA4",hex(sample))
        assertEquals(sample,MiniCanEnvelope.decode(MiniCanEnvelope.encode(sample)))
    }
    @Test fun corruptionAndUnsupportedIdRejected() {
        val b=MiniCanEnvelope.encode(sample);b[19]=0
        assertNull(MiniCanEnvelope.decode(b))
        assertNull(MiniCanEnvelope.decode(b.copyOf(27)))
        assertNull(MiniCanEnvelope.normalize(hex(sample.copy(extended=false,identifier=0x7E8)),true))
    }
    @Test fun gapsAndClockRollbackRejectWholeBatch() {
        assertNull(MiniCanEnvelope.normalize(hex(sample)+"\n"+hex(sample.copy(sequence=3)),true))
        assertNull(MiniCanEnvelope.normalize(hex(sample)+"\n"+hex(sample.copy(sequence=2,millis=9)),true))
        assertNotNull(MiniCanEnvelope.normalize(hex(sample)+"\n"+hex(sample.copy(sequence=2)),true))
    }
    @Test fun routesToExistingJ1939AndUdsDecoders() {
        assertEquals(AutocomRecordedOutcome.DECODED,MiniCanEnvelope.review(hex(sample),"",true).outcome)
        val uds=MiniCanRecord(1,10,0x7E8,false,listOf(7,0x59,2,255,0x12,0x34,0x56,1))
        assertEquals(AutocomRecordedOutcome.DECODED,MiniCanEnvelope.review(hex(uds),"7E8",false).outcome)
    }
}
