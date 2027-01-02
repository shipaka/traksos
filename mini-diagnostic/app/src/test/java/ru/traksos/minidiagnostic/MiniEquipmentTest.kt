package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniEquipmentTest {
    private fun noData(id:String)=MiniScanBlock(id,"ЭБУ "+id.removePrefix("S6_"),emptyList(),false,
        readNote=CdpReadObservation.NO_DATA.label)
    private fun yes(id:String)=MiniScanBlock(id,id,listOf("Код 42"),true)
    private fun board(vararg rows:MiniScanBlock)=miniBlockBoard(rows.toList(),rows.map{it.id to it.title},null,false,false)
    private fun assess(vararg rows:MiniScanBlock)=miniReadAttention(board(*rows).items)

    @Test fun allScaniaTargetsHaveNamesAndNoDataDoesNotProveInstallation(){
        val plan=miniScaniaPlan()
        assertEquals(27,plan.size)
        val answered=setOf("00","0B","17","2F","30","1E","27","19")
        val rows=plan.map{(id,_)->if(id.removePrefix("S6_") in answered)yes(id) else noData(id)}
        val board=miniBlockBoard(rows,plan,null,false,false)
        assertFalse(board.items.any(MiniBlockFilter.MISSING::includes))
        val missing=board.items.filter(MiniBlockFilter.OPTIONS::includes)
        assertEquals(19,missing.size)
        for(item in missing){
            assertTrue(item.catalog)
            assertTrue(item.driverTitle().any{it in 'А'..'я'})
            assertTrue(item.driverHint()!!.contains(item.id.removePrefix("S6_")))
            assertFalse(item.block!!.responded)
            assertFalse(item.block!!.listRead)
        }
        assertFalse(miniReadAttention(board.items).warning)
        assertTrue(miniReadAttention(board.items).gearboxQuestion)
        assertEquals(listOf("коробка передач"),miniReadAttention(board.items,MiniGearbox.ROBOT).missing)
    }
    @Test fun namedTargetShownDuringPollingAndBeforeAnIdentity(){
        val plan=miniScaniaPlan()
        for((id,_) in plan){
            val board=miniBlockBoard(emptyList(),plan,id,true,false)
            assertEquals(miniEquipment(id)!!.name,board.current)
            assertFalse(miniReadAttention(board.items).warning)
        }
        val scan=MiniScanState()
        scan.beginScania("E8")
        scan.updateScania(noData("S6_E8"),"Подключение к ЭБУ E8")
        assertTrue(scan.notice.contains("Передняя камера"))
    }
    @Test fun oneAddressIsNotAnInventoryAndTheNetworkHasNoFabricatedTargets(){
        assertFalse(assess(noData("S6_19")).warning)
        assertFalse(assess(noData("CAN/0"),noData("OTHER/11")).warning)
        assertEquals(listOf("Координатор"),assess(noData("S6_27")).missing)
        assertEquals(listOf("Основной модуль"),assess(noData("GM")).missing)
        assertEquals(setOf("Двигатель","Тормоза","Управление движением","Основной модуль"),
            assess(noData("MR"),noData("BS"),noData("FR"),noData("GM")).missing.toSet())
        assertFalse(assess(noData("FM"),noData("SUSPENSION")).warning)
    }
    @Test fun oldResultsRefusalsAndUnattemptedTargetsAreNotReportedAsNoReply(){
        val rows=listOf(noData("S6_00"),noData("S6_0B").copy(refused=true),yes("S6_27").copy(complete=false))
        val units=miniBlockBoard(rows,miniScaniaPlan(),null,false,false,oldIds=setOf("S6_00")).items
        val check=miniReadAttention(units)
        assertTrue(check.missing.isEmpty())
        assertEquals(setOf("Тормоза","Координатор"),check.unread.toSet())
        assertFalse(miniReadAttention(miniBlockBoard(rows,miniScaniaPlan(),null,false,true).items).warning)
        val stopped=miniReadAttention(miniBlockBoard(emptyList(),miniScaniaPlan(),null,false,false).items)
        assertEquals(3,stopped.skipped.size)
        assertFalse(stopped.warning)
        assertFalse(stopped.gearboxQuestion)
    }
    @Test fun robotNeedsOneMatchingControllerNotEveryCatalogueVariant(){
        val both=board(noData("S6_03"),noData("S6_DC")).items
        assertFalse(miniReadAttention(both,MiniGearbox.MANUAL).warning)
        assertTrue(miniReadAttention(both,MiniGearbox.ROBOT).warning)
        for(rows in listOf(listOf(yes("S6_DC"),noData("S6_03")),listOf(noData("S6_DC"),yes("S6_03")))){
            val check=miniReadAttention(board(*rows.toTypedArray()).items,MiniGearbox.ROBOT)
            assertFalse(check.warning)
            assertFalse(check.gearboxQuestion)
        }
        assertTrue(miniReadAttention(board(noData("GS")).items,MiniGearbox.ROBOT).warning)
        assertTrue(miniReadAttention(board(noData("S6_03")).items,MiniGearbox.ROBOT).gearboxAlternate)
    }
    @Test fun failedRetryWarnsAboutCurrentTargetEvenWhenRestoringOldData(){
        val scan=MiniScanState()
        scan.rows=listOf(yes("S6_00"),yes("S6_0B"))
        scan.beginScania("00")
        scan.accept(MiniBenchResult(MiniBenchOutcome.SPP_NO_ECU_DATA,"",blocks=listOf(noData("S6_00"))),null)
        assertTrue(scan.showingPrevious)
        assertTrue(scan.failedTargets.contains("Двигатель"))
        assertFalse(scan.failedTargets.contains("Тормоза"))
        scan.beginScania("0B")
        assertEquals("",scan.failedTargets)
    }
    @Test fun fullBatchKeepsFreshDataAfterTheFirstAddress(){
        val scan=MiniScanState()
        scan.rows=listOf(yes("MR"))
        scan.begin(AddressedFaultProfile.MR,true)
        scan.rows=listOf(noData("MR"),yes("BS"))
        scan.restorePreviousIfNoResponse()
        assertFalse(scan.showingPrevious)
        assertTrue(scan.rows.any{it.id=="BS" && it.listRead})
    }
    @Test fun seriesPicturesAreExamplesOnlyForMatchingGenerations(){
        assertEquals(MiniVehiclePhoto.SCANIA_G,miniSeriesPhoto("Scania · G · 2011"))
        assertEquals(MiniVehiclePhoto.SCANIA_P,miniSeriesPhoto("Scania · P · 2012 · Двигатель"))
        assertEquals(MiniVehiclePhoto.SCANIA_R,miniSeriesPhoto("Scania · R · 2010"))
        assertEquals(MiniVehiclePhoto.ACTROS,miniSeriesPhoto("Mercedes-Benz · Actros MP3 · 2013"))
        for(other in listOf("Scania · PGR · 2011","Scania · G · 2021","Scania · R · 2016","Volvo · G · 2011",
            "Mercedes-Benz · Actros MP4 · 2013","Не выбрана"))assertNull(miniSeriesPhoto(other))
    }
}
