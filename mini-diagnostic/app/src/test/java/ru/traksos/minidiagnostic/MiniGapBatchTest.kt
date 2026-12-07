package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniGapBatchTest {
    private val a=MiniGapHint(MiniGapTokenKind.UDS_RECORD,"DTC 123456 ST 01")
    private val b=MiniGapHint(MiniGapTokenKind.UDS_NRC,"NRC 31")
    private fun keys(hints:List<MiniGapHint>)=MiniGapQueue.batchKeys(VehicleKind.TRAILER,
        AutocomRecordedRoute.TRAILER_FRONT,AutocomRecordedFormat.UDS_ISOTP,MiniCaptureOrigin.TRAKSOS,hints)
    @Test fun onlyValidStructuredHintsWithoutGuessedIdentity(){
        val r=keys(listOf(a,a,b,MiniGapHint(MiniGapTokenKind.UDS_NRC,"NRC 78"),
            MiniGapHint(MiniGapTokenKind.UDS_RECORD,"DTC 123456 ST 01 RAW"),
            MiniGapHint(MiniGapTokenKind.DTC,"AB123"),
            MiniGapHint(MiniGapTokenKind.KWP_SID,"RX D9")))
        assertEquals(2,r.size)
        assertEquals(MiniGapReason.NO_DICTIONARY,r[0].reason)
        assertEquals(MiniGapReason.MEMORY_UNAVAILABLE,r[1].reason)
        assertTrue(r.all{it.manufacturer.isEmpty()&&it.part.isEmpty()&&it.hardware.isEmpty()&&it.software.isEmpty()})
        assertTrue(r.all{MiniGapQueue.valid(it)})
    }
    @Test fun incrementsOncePerBatchAndKeepsOldCases(){
        val r=keys(listOf(a,b))
        val first=MiniGapQueue.addBatch(emptyList(),r,20)!!
        val second=MiniGapQueue.addBatch(first,listOf(r[0],r[0]),10)!!
        assertEquals(2,second.size)
        assertEquals(2,second.single{it.key==r[0]}.occurrences)
        assertEquals(10L,second.single{it.key==r[0]}.firstSeen)
        assertEquals(1,second.single{it.key==r[1]}.occurrences)
    }
    @Test fun capacityFailureIsAtomic(){
        val r=keys(listOf(a,b))
        val existing=(0 until (MiniGapQueue.LIMIT-1)).map{MiniGapEntry(r[0].copy(part="P"+it),1,1)}
        assertNull(MiniGapQueue.addBatch(existing,r,2))
        assertEquals(MiniGapQueue.LIMIT-1,existing.size)
        assertTrue(existing.all{it.occurrences==1})
        assertNotNull(MiniGapQueue.addBatch(existing,listOf(r[0]),2))
        assertNull(MiniGapQueue.addBatch(existing,listOf(r[0].copy(token="bad")),2))
    }
    @Test fun corruptStoredRowsAreNotSilentlyDropped(){
        val k=keys(listOf(a)).single()
        val row=MiniGapEntry(k,1,1)
        assertNull(MiniGapQueue.addBatch(listOf(row,row),listOf(k),2))
        assertNull(MiniGapQueue.addBatch(listOf(row.copy(occurrences=0)),listOf(k),2))
        assertNull(MiniGapQueue.addBatch(listOf(row.copy(lastSeen=0)),listOf(k),2))
        assertNull(MiniGapQueue.addBatch(listOf(row.copy(key=k.copy(token="bad"))),listOf(k),2))
    }
    @Test fun fullBatchKeepsOrderingAndSaturatesCounts(){
        val k=keys(listOf(a)).single()
        val old=(0 until MiniGapQueue.LIMIT).map{
            MiniGapEntry(k.copy(part="P"+it),10,20,Int.MAX_VALUE)
        }
        val update=old.take(128).map{it.key}
        val result=MiniGapQueue.addBatch(old,update,5)!!
        assertEquals(MiniGapQueue.LIMIT,result.size)
        assertEquals(update.reversed(),result.take(128).map{it.key})
        assertTrue(result.take(128).all{it.firstSeen==5L&&it.lastSeen==20L&&it.occurrences==Int.MAX_VALUE})
        assertEquals(old.drop(128),result.drop(128))
        assertNull(MiniGapQueue.addBatch(old,listOf(update.first(),k),30))
    }
}
