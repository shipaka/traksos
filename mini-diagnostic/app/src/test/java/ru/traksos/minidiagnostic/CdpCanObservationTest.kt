package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class CdpCanObservationTest {
    @Test fun publishedExamples(){
        for(rate in listOf(250,500)){
            val a=CdpCanObservationParser.parse("*66A_1_${rate}_18DB33F1_00000000_000_0#")!!
            assertTrue(a.extendedCandidate);assertTrue(a.publishedObdExample);assertEquals(rate,a.bitrateKbps)
            val b=CdpCanObservationParser.parse("*66A_0_${rate}_7DF_000_000_0#")!!
            assertFalse(b.extendedCandidate);assertTrue(b.publishedObdExample)
        }
    }
    @Test fun longPsaShapeRetainsIndependentAddressAndSuffix(){
        val observed="*66A_0_500_752_652_000_752_01_3E_00_00_00_00_00d02_200"
        for(suffix in listOf("#","H03L08")){
            val c=CdpCanObservationParser.parse(observed+suffix)!!
            assertTrue(c.longPsaProfileCandidate)
            assertFalse(c.publishedObdExample)
            assertEquals(0x752L,c.firstIdentifier)
            assertEquals(0x652L,c.secondIdentifier)
            assertEquals(suffix!="#",c.observedAlternateSuffix)
        }
        assertNull(CdpCanObservationParser.parse(observed.replace("_000_752_","_000_753_")+"#"))
        assertNull(CdpCanObservationParser.parse(observed.replace("752","852")+"#"))
        assertNull(CdpCanObservationParser.parse(observed+"H03L09"))
        assertNull(CdpCanObservationParser.parse(observed.replace("_500_","_250_")+"#"))
        assertEquals(1,CdpTranscriptReview.review("TX "+observed+"#\nRX *256")!!.canConfigurations.size)
    }
    @Test fun rejectsWrongWidthAndRange(){
        for(s in listOf("*66A_1_250_7DF_000_000_0#","*66A_1_250_FFFFFFFF_00000000_000_0#",
            "*66A_0_500_800_000_000_0#","*66A_1_125_18DB33F1_00000000_000_0#",
            "*66A_1_250_18DB33F1_00000000_000_0"))
            assertNull(CdpCanObservationParser.parse(s))
    }
    @Test fun transcriptKeepsEvidenceSeparate(){
        val r=CdpTranscriptReview.review("TX *66A_1_250_18DB33F1_00000000_000_0#\nRX *88 0\nTX *607")!!
        assertEquals(3,r.frames)
        assertEquals(1,r.counts[AutocomWireKind.CHANNEL_CANDIDATE])
        assertEquals(1,r.counts[AutocomWireKind.ADAPTER_STATUS])
        assertEquals(1,r.canConfigurations.size)
        assertFalse(r.incomplete)
        assertNull(CdpTranscriptReview.review("RX bad"))
    }
}
