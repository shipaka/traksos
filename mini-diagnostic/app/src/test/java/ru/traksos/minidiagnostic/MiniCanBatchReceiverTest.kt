package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
class MiniCanBatchReceiverTest {
    private fun manifest(flags:Int=0):ByteArray {
        val raw=byteArrayOf(0x42,1,3,flags.toByte(),1,0,0,0,0,0)
        val crc=MiniCanEnvelope.crc(raw,8);raw[8]=crc.toByte();raw[9]=(crc ushr 8).toByte();return raw
    }
    private val parts=MiniCanBenchBatch.records.flatMap(MiniCanFragments::split)
    @Test fun allRecordsOnlyAfterComplete() {
        val a=MiniCanBatchReceiver()
        assertEquals(BatchState.WAIT_FRAGMENT,a.accept(MiniCanBenchBatch.MANIFEST,manifest(),0))
        parts.forEachIndexed{i,p->
            assertTrue(a.completeRecords().isEmpty())
            a.accept(MiniCanBenchBatch.fragments[i],p,i+1L)
        }
        assertEquals(BatchState.COMPLETE,a.state)
        assertEquals(MiniCanBenchBatch.records,a.completeRecords())
    }
    @Test fun overflowAndMalformedManifestRejected() {
        val a=MiniCanBatchReceiver()
        assertEquals(BatchState.FAILED,a.accept(MiniCanBenchBatch.MANIFEST,manifest(1),0))
        assertTrue(a.completeRecords().isEmpty())
        val b=MiniCanBatchReceiver()
        assertEquals(BatchState.FAILED,b.accept(MiniCanBenchBatch.MANIFEST,manifest().apply{this[9]=0},0))
    }
    @Test fun gapAndWrongCharacteristicFail() {
        val a=MiniCanBatchReceiver();a.accept(MiniCanBenchBatch.MANIFEST,manifest(),0)
        assertEquals(BatchState.FAILED,a.accept(MiniCanBenchBatch.fragments[2],parts[2],1))
        val b=MiniCanBatchReceiver();b.accept(MiniCanBenchBatch.MANIFEST,manifest(),0)
        b.accept(MiniCanBenchBatch.fragments[0],parts[0],1)
        b.accept(MiniCanBenchBatch.fragments[1],parts[1],2)
        assertEquals(BatchState.WAIT_FRAGMENT,b.accept(MiniCanBenchBatch.fragments[2],parts[4],3))
        assertEquals(BatchState.FAILED,b.accept(MiniCanBenchBatch.fragments[3],parts[5],4))
    }
    @Test fun timeoutAndPartialBatchNeverExposed() {
        val a=MiniCanBatchReceiver();a.accept(MiniCanBenchBatch.MANIFEST,manifest(),0)
        a.accept(MiniCanBenchBatch.fragments[0],parts[0],1)
        assertTrue(a.completeRecords().isEmpty())
        assertEquals(BatchState.FAILED,a.accept(MiniCanBenchBatch.fragments[1],parts[1],10000))
    }
}
