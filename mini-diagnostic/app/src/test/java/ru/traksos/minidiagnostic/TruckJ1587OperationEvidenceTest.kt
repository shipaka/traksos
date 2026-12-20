package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

/** Synthetic offline fixtures, not a recorded vehicle exchange. */
class TruckJ1587OperationEvidenceTest {
    private fun frame(vararg values:Int):ByteArray =
        (values.toList()+((-values.sum()) and 255)).map{it.toByte()}.toByteArray()
    @Test fun addressedAndBroadcastAreDistinguished() {
        val response=listOf(frame(128,194,2,100,0x23))
        assertEquals(LegacyOperationEvidence.TableObserved(128,1,true),
            TruckJ1587OperationEvidence.observe(frame(172,128,194,128),response))
        assertEquals(LegacyOperationEvidence.TableObserved(128,1,false),
            TruckJ1587OperationEvidence.observe(frame(172,0,194),response))
        assertTrue(TruckJ1587OperationEvidence.observe(frame(172,128,194,129),response) is LegacyOperationEvidence.Rejected)
        assertTrue(TruckJ1587OperationEvidence.observe(frame(172,128,194,128),emptyList()) is LegacyOperationEvidence.Rejected)
    }
    @Test fun clearAcknowledgementsAreOnlyOccurrenceCountEvidence() {
        assertEquals(LegacyOperationEvidence.CountClearAcknowledged(128,false),
            TruckJ1587OperationEvidence.observe(frame(172,195,3,128,100,0x63),listOf(frame(128,196,2,100,0x63))))
        assertEquals(LegacyOperationEvidence.CountClearAcknowledged(128,true),
            TruckJ1587OperationEvidence.observe(frame(172,195,3,128,0,0x80),listOf(frame(128,196,2,0,0x80))))
    }
    @Test fun clearNeverInferredFromSilenceWrongCodeOrUnsupportedReply() {
        val q=frame(172,195,3,128,100,0x63)
        val a=frame(128,196,2,100,0x63)
        val bad=listOf(emptyList(),listOf(a,a),listOf(frame(129,196,2,100,0x63)),
            listOf(frame(128,196,2,101,0x63)),listOf(frame(128,196,2,100,0x62)),
            listOf(frame(128,196,2,100,0x83)),listOf(frame(128,194,0)),
            listOf(frame(128,196,3,100,0x63,0)),listOf(a.copyOf().also { it[0]=0 }))
        for(replies in bad) assertTrue(TruckJ1587OperationEvidence.observe(q,replies) is LegacyOperationEvidence.Rejected)
        for(flags in listOf(0x23,0x43,0xE3))
            assertTrue(TruckJ1587OperationEvidence.observe(frame(172,195,3,128,100,flags),listOf(a)) is LegacyOperationEvidence.Rejected)
    }
}
