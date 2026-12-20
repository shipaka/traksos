package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniScanResultTest {
    @Test fun vehicleSelectionBuildsBatchWithoutPickingBlocks(){
        val brand=TruckCatalog.candidates.single{it.maker=="Mercedes-Benz"}
        val truck=MiniSelectedRead.truck(VehicleKind.TRUCK,brand,"Actros MP3",2013,null)!!
        var batch=MiniAddressedBatch.start(truck,false)
        val ids=mutableListOf<String>()
        while(batch!=null && ids.size<10){
            ids.add(batch.current.name)
            batch=batch.finish(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,""),true).next
        }
        assertEquals(listOf("MR","BS","GS","FR","GM","INS","EAPU"),ids)
        assertNull(batch)
    }
    @Test fun recordedListsKeepLeadingZeroesAndStaySeparate(){
        val engine=AddressedFaultProfile.MR.screenCodes("*22 225 67 21 64 0 63 27 64 0 84 15 64 0 28 4 66 0 39 9 66 0")
        val brakes=AddressedFaultProfile.BS.screenCodes("*6 225 43 40 66 0")
        val fr=AddressedFaultProfile.FR.screenCodes("*12 225 5 8 66 0 255 40 41 1 1 255")
        assertEquals(listOf("Код 6721","Код 6327","Код 8415","Код 2804","Код 3909"),engine)
        assertEquals(listOf("Код 4340"),brakes)
        assertEquals("Код 0508",fr.first())
    }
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
