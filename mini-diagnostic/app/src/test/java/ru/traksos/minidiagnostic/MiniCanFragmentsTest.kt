package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
class MiniCanFragmentsTest {
    private val fragments=MiniCanFragments.split(MiniCanFragments.sample)
    @Test fun exactTwoAttPayloads() {
        assertEquals(listOf(20,20),fragments.map{it.size})
        val a=MiniCanFragmentAssembler()
        assertEquals(FragmentState.WAIT_SECOND,a.accept(fragments[0],10))
        assertEquals(FragmentState.COMPLETE,a.accept(fragments[1],11))
        assertEquals(MiniCanFragments.sample,a.record)
    }
    @Test fun reversedRepeatedAndMissingFragmentsRejected() {
        assertEquals(FragmentState.FAILED,MiniCanFragmentAssembler().accept(fragments[1],10))
        val a=MiniCanFragmentAssembler()
        a.accept(fragments[0],10)
        assertEquals(FragmentState.FAILED,a.accept(fragments[0],11))
        assertNull(a.record)
    }
    @Test fun wrongSequenceTimeOrCrcRejected() {
        for(bad in listOf(fragments[1].clone().apply{this[2]=2},fragments[1].clone().apply{this[19]=(this[19].toInt() xor 1).toByte()})){
            val a=MiniCanFragmentAssembler();a.accept(fragments[0],10)
            assertEquals(FragmentState.FAILED,a.accept(bad,11))
        }
        val a=MiniCanFragmentAssembler();a.accept(fragments[0],10)
        assertEquals(FragmentState.FAILED,a.accept(fragments[1],2010))
    }
    @Test fun capabilityDoesNotAuthorizeEcu() {
        assertTrue(BenchCapabilities.hasCanSample(byteArrayOf(0x54,0x53,0x4D,0x44,1,2,7,0)))
        val a=MiniBenchState().select(MiniAdapterKind.TRAKSOS).begin()
        val b=a.complete(a.epoch,MiniAdapterKind.TRAKSOS,MiniBenchResult(MiniBenchOutcome.BLE_CAN_SAMPLE,"sample"))
        assertEquals(MiniBenchPhase.FINISHED,b.phase)
        assertFalse(b.liveEcuAllowed())
    }
}
