package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReportAckLedgerTest {
    private fun id(n:Int)="00000000-0000-4000-8000-"+n.toString().padStart(12,'0')
    private val account=id(1)
    @Test fun exactReceiptOnly(){
        assertEquals(listOf(id(2)),MiniReportAckLedger.record(account,emptyList(),id(2),id(2)))
        assertNull(MiniReportAckLedger.record(account,emptyList(),id(2),id(3)))
        assertNull(MiniReportAckLedger.record(account,emptyList(),id(2),null))
        assertNull(MiniReportAckLedger.record(account,emptyList(),id(2),2))
    }
    @Test fun duplicateReceiptRefreshesWithoutDuplicate(){
        assertEquals(listOf(id(3),id(2)),MiniReportAckLedger.record(account,listOf(id(2),id(3)),id(2),id(2)))
    }
    @Test fun malformedAccountReportAndStoredIdsDenied(){
        assertNull(MiniReportAckLedger.record("bad",emptyList(),id(2),id(2)))
        assertNull(MiniReportAckLedger.record(account,emptyList(),"bad","bad"))
        assertNull(MiniReportAckLedger.record(account,listOf("bad"),id(2),id(2)))
        assertNull(MiniReportAckLedger.record(account,listOf(id(2),id(2)),id(3),id(3)))
    }
    @Test fun boundedNewestReceiptsNeverFabricateMissingId(){
        val old=(10 until 10+MiniReportAckLedger.MAX_RECEIPTS).map{ id(it) }
        val next=MiniReportAckLedger.record(account,old,id(9000),id(9000))!!
        assertEquals(MiniReportAckLedger.MAX_RECEIPTS,next.size)
        assertFalse(id(10) in next);assertTrue(id(11) in next);assertEquals(id(9000),next.last())
    }
    @Test fun corruptOversizedLedgerDenied(){
        val old=(10 until 11+MiniReportAckLedger.MAX_RECEIPTS).map{ id(it) }
        assertFalse(MiniReportAckLedger.valid(account,old))
        assertNull(MiniReportAckLedger.record(account,old,id(9000),id(9000)))
    }
}
