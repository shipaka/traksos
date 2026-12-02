package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniBleKlineTest {
    @Test fun exactSampleAndCapabilities(){
        val bytes=MiniBleKline.sampleBytes()
        val receiver=MiniBleKlineReceiver()
        val pages=(bytes.size+13)/14
        for(i in 0 until pages)assertEquals(if(i==pages-1)WindowPullState.COMPLETE else WindowPullState.MORE,
            receiver.accept(MiniBleKline.page(bytes,i),i*100L))
        val caps=byteArrayOf(0x54,0x53,0x4d,0x44,1,5,63,0)
        assertTrue(BenchCapabilities.hasKlineWindow(caps));assertTrue(BenchCapabilities.hasCanWindow(caps))
        assertFalse(BenchCapabilities.hasKlineWindow(caps.clone().apply{this[6]=31}))
    }
    @Test fun rejectGapCorruptionAndStale(){
        val bytes=MiniBleKline.sampleBytes()
        assertEquals(WindowPullState.FAILED,MiniBleKlineReceiver().accept(MiniBleKline.page(bytes,1),0))
        val stale=MiniBleKlineReceiver()
        stale.accept(MiniBleKline.page(bytes,0),0)
        assertEquals(WindowPullState.FAILED,stale.accept(MiniBleKline.page(bytes,1),2000))
        val altered=bytes.clone().apply{this[10]=(this[10].toInt() xor 1).toByte()}
        val bad=MiniBleKlineReceiver()
        for(i in 0 until (altered.size+13)/14)bad.accept(MiniBleKline.page(altered,i),i*100L)
        assertEquals(WindowPullState.FAILED,bad.state)
    }
}
