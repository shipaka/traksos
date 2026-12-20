package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniScanResultTest {
    @Test fun onlyCompleteListsCanBeEmpty(){
        val ok=MiniScanBlock("MR","Двигатель",emptyList(),true)
        assertEquals("Ошибок нет",ok.summary)
        assertNotEquals(ok.summary,ok.copy(complete=false).summary)
        assertNotEquals(ok.summary,ok.copy(linkOnly=true).summary)
        assertNotEquals(ok.summary,ok.copy(refused=true).summary)
    }
    @Test fun blockRetryPreservesOtherBlocksAndNewScanResets(){
        val scan=MiniScanState()
        val mr=AddressedFaultProfile.MR
        val bs=AddressedFaultProfile.BS
        scan.begin(mr,true)
        for(p in listOf(mr,bs))scan.accept(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",
            blocks=listOf(MiniScanBlock(p.name,p.screenName,listOf(p.name),true))),p)
        scan.begin(mr,false)
        scan.accept(MiniBenchResult(MiniBenchOutcome.FAILED,""),mr)
        assertEquals(listOf("BS"),scan.rows.single{it.id=="BS"}.codes)
        assertFalse(scan.rows.single{it.id=="MR"}.responded)
        scan.begin(mr,true)
        assertTrue(scan.rows.isEmpty())
    }
    @Test fun noDataDoesNotCreateAHealthyBlock(){
        assertTrue(miniScanRows(CdpJ1939Route.CAN_6_14_250,CdpJ1939Reply.NoData,null,false,true).isEmpty())
    }
}
