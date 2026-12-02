package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniBleWindowTest {
    private val raw=MiniBleWindow.sampleBytes()
    private fun pages(bytes:ByteArray)= (0 until (bytes.size+13)/14).map{MiniBleWindow.page(bytes,it)}
    @Test fun wholeWindowMatchesBinaryImport(){
        val r=MiniBleWindowReceiver()
        pages(raw).forEachIndexed{i,p->assertEquals(if(i==pages(raw).lastIndex)WindowPullState.COMPLETE else WindowPullState.MORE,r.accept(p,i.toLong()))}
        assertEquals(MiniCaptureBinary.read(java.io.ByteArrayInputStream(raw)),r.text)
        assertEquals(9,r.text!!.lines().size)
    }
    @Test fun reorderedDuplicateAndCorruptRejected(){
        assertEquals(WindowPullState.FAILED,MiniBleWindowReceiver().accept(pages(raw)[1],0))
        val r=MiniBleWindowReceiver();r.accept(pages(raw)[0],0)
        assertEquals(WindowPullState.FAILED,r.accept(pages(raw)[0],1))
        val b=MiniBleWindowReceiver()
        assertEquals(WindowPullState.FAILED,b.accept(pages(raw)[0].clone().apply{this[6]=0},0))
    }
    @Test fun prematureEndAndTimeout(){
        val r=MiniBleWindowReceiver()
        assertEquals(WindowPullState.FAILED,r.accept(pages(raw)[0].clone().apply{this[5]=1},0))
        val t=MiniBleWindowReceiver();t.accept(pages(raw)[0],0)
        assertEquals(WindowPullState.FAILED,t.accept(pages(raw)[1],2000))
        assertNull(t.text)
    }
    @Test fun maximumCapacityCanBeReassembled(){
        val bytes=MiniCaptureBinary.header(128)+(1..128).fold(byteArrayOf()){a,i->a+MiniCanEnvelope.encode(MiniCanFragments.sample.copy(sequence=i.toLong(),millis=i.toLong()))}
        val r=MiniBleWindowReceiver()
        val all=pages(bytes)
        assertEquals(MiniBleWindow.MAX_PAGES,all.size)
        all.forEachIndexed{i,p->r.accept(p,i.toLong())}
        assertEquals(WindowPullState.COMPLETE,r.state)
        assertEquals(129,r.text!!.lines().size)
    }
}
