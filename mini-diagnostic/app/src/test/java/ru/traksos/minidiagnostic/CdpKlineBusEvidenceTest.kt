package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpKlineBusEvidenceTest {
    private fun b(vararg v:Int)=v.map{it.toByte()}.toByteArray()
    @Test fun observedEngineReplyLengthAndChecksum(){
        assertEquals(CdpKlineFrameState.VALID_SHAPE,CdpKlineBusEvidence.inspectHondaFrame(b(0,3,253)))
        assertEquals(CdpKlineFrameState.INVALID_LENGTH,CdpKlineBusEvidence.inspectHondaFrame(b(0,3,253,254)))
        assertEquals(CdpKlineFrameState.INVALID_CHECKSUM,CdpKlineBusEvidence.inspectHondaFrame(b(0,3,252)))
        assertEquals(CdpKlineFrameState.INVALID_LENGTH,CdpKlineBusEvidence.inspectHondaFrame(b(0)))
    }
    @Test fun echoMustNotConsumeFollowingReply(){
        val tx=b(10,20,30)
        val reply=b(0,3,253,254)
        val r=CdpKlineBusEvidence.separateExpectedEcho(tx,tx+reply)
        assertEquals(CdpKlineEchoState.EXACT_PREFIX,r.state)
        assertArrayEquals(reply,r.remaining)
    }
    @Test fun ambiguityPreservesInput(){
        val tx=b(10,20,30)
        for(rx in listOf(b(10,20),b(10,21,30),b(0,3,253))){
            val r=CdpKlineBusEvidence.separateExpectedEcho(tx,rx)
            assertArrayEquals(rx,r.remaining)
            assertTrue(r.state in listOf(CdpKlineEchoState.INCOMPLETE_OR_AMBIGUOUS,CdpKlineEchoState.NO_PREFIX))
        }
        assertEquals(CdpKlineEchoState.ECHO_ONLY,CdpKlineBusEvidence.separateExpectedEcho(tx,tx).state)
    }
}
