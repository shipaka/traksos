package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReadBranchTest {
    @Test fun everyTruckModelWithAnAvailableYearIsReachableInItsBranch(){
        for(truck in TruckCatalog.candidates)for(branch in listOf(MiniReadBranch.NETWORK,MiniReadBranch.OEM)){
            var anyModel=false
            for(model in truck.families){
                val available=MiniReadModels.years(truck.maker,model).any{year->
                    miniCatalogYearAvailable(branch,truck.maker,model,year)
                }
                assertEquals("$branch ${truck.maker} $model",available,
                    miniCatalogModelAvailable(branch,truck.maker,model))
                if(available)anyModel=true
            }
            assertEquals("$branch ${truck.maker}",anyModel,miniCatalogMakeAvailable(branch,truck))
        }
    }

    @Test fun compactModeRowsRetainEveryIndependentBranchAndOrder(){
        val all=MiniReadBranch.entries.toList()
        assertEquals(all,miniReadBranchRows(1).flatten())
        assertEquals(all,miniReadBranchRows(2).flatten())
        assertEquals(listOf(1,1,1),miniReadBranchRows(1).map{it.size})
        assertEquals(listOf(listOf(MiniReadBranch.AUTO),listOf(MiniReadBranch.OEM,MiniReadBranch.NETWORK)),miniReadBranchRows(2))
        assertEquals(all.size,miniReadBranchRows(2).flatten().distinct().size)
    }

    @Test fun explicitBranchesNeverFallBackToAnotherProtocol(){
        val network=MiniAutoRead.Network(setOf(CdpJ1939Route.CAN_6_14_250))
        val direct=MiniAutoRead.Direct(listOf(AddressedFaultProfile.MR))
        val link=MiniAutoRead.Link(AddressedFaultProfile.FM)
        assertTrue(MiniReadBranch.AUTO.permits(network))
        assertTrue(MiniReadBranch.AUTO.permits(direct))
        assertTrue(MiniReadBranch.OEM.permits(direct))
        assertTrue(MiniReadBranch.OEM.permits(link))
        assertFalse(MiniReadBranch.OEM.permits(network))
        assertTrue(MiniReadBranch.NETWORK.permits(network))
        assertFalse(MiniReadBranch.NETWORK.permits(direct))
        assertFalse(MiniReadBranch.NETWORK.permits(link))
        assertTrue(MiniReadBranch.entries.all{it.permits(MiniAutoRead.Blocked("NO_EXACT_BINDING"))})
    }

    @Test fun dualRouteVehicleHonorsExplicitChoiceOnlyWithConfirmedNetwork(){
        val actros=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013)
        val a=CdpJ1939Route.CAN_6_14_250
        val b=CdpJ1939Route.CAN_6_14_500
        // Synthetic resolver input only; no claim that MP3 has these networks.
        assertTrue(MiniReadBranch.AUTO.resolve(actros,null,listOf(a,b),b,false) is MiniAutoRead.Direct)
        assertEquals(listOf(b,a),(MiniReadBranch.NETWORK.resolve(actros,null,listOf(a,b),b,false) as MiniAutoRead.Network).routes.toList())
        assertTrue(MiniReadBranch.NETWORK.resolve(actros,null,emptyList(),null,false) is MiniAutoRead.Blocked)
        assertTrue(MiniReadBranch.NETWORK.resolve(actros,AddressedFaultProfile.MR,listOf(a),null,false) is MiniAutoRead.Blocked)
        assertTrue(MiniReadBranch.OEM.resolve(actros,null,listOf(a),null,false) is MiniAutoRead.Direct)
    }

    @Test fun explicitCatalogDisablesUnboundModelsAndDoesNotInventRoutes(){
        assertFalse(miniCatalogModelAvailable(MiniReadBranch.OEM,"Hyundai","HD78"))
        assertFalse(miniCatalogYearAvailable(MiniReadBranch.OEM,"Scania","G",2006))
        assertTrue(miniCatalogYearAvailable(MiniReadBranch.OEM,"Scania","G",2011))
        assertTrue(miniCatalogModelAvailable(MiniReadBranch.NETWORK,"Volvo","FH"))
        assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status("Volvo","FH",2011))
        assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status("Hyundai","HD78",2023))
        assertFalse(miniCatalogYearAvailable(MiniReadBranch.NETWORK,"Hyundai","HD78",2023))
        assertTrue(miniCatalogYearAvailable(MiniReadBranch.AUTO,"Hyundai","HD78",2023))
    }

    @Test fun navigationAndGeneralReadAreIndependentOfReferenceNames(){
        assertNull(MiniReadCatalogPage.BRAND.previous())
        assertEquals(MiniReadCatalogPage.BRAND,MiniReadCatalogPage.MODEL.previous())
        assertEquals(MiniReadCatalogPage.MODEL,MiniReadCatalogPage.YEAR.previous())
        assertFalse(MiniOemCoverage(0,2,0).canReadAll)
        assertTrue(MiniOemCoverage(1,0,0).canReadAll)
        assertTrue(MiniOemCoverage(0,0,27).canReadAll)
    }

    @Test fun modelYearsReuseExistingFamilyWithoutClaimingNewRoutes(){
        val old=MiniOemCoverageIndex.status("Scania","G",2011)
        assertEquals(27,ScaniaS6.routeCount())
        assertEquals(26,old.scaniaAddresses)
        assertEquals(ScaniaS6.trucks().size,old.scaniaAddresses)
        assertEquals(old,MiniOemCoverageIndex.status("Scania","G",2015))
        assertEquals(old,MiniOemCoverageIndex.status("Scania","R",2011))
        assertFalse(MiniOemCoverageIndex.status("Scania","G",2006).usable)
        val mp3=MiniOemCoverageIndex.status("Mercedes-Benz","Actros MP3",2013)
        val enabled=AddressedVehicle.fieldProfiles("Mercedes-Benz","Actros MP3",2013)
        assertEquals(14,mp3.listCount)
        assertEquals(mp3.listCount,enabled.count{it.canReadList})
        assertEquals(setOf("ECU_07","ECU_98"),enabled.filterNot{it.canReadList}.map{it.name}.toSet())
        assertFalse(enabled.any{it.archiveOnly || it.closing.isEmpty()})
        assertEquals(2,mp3.linkCount)
        assertEquals(mp3,MiniOemCoverageIndex.status("Mercedes-Benz","Actros MP3",2009))
        assertTrue(MiniOemCoverageIndex.hasModel("Scania","G"))
        assertFalse(MiniOemCoverageIndex.status("MAN","TGA",2011).usable)
    }

    @Test fun sameNamedEcuVariantAcrossBrandsIsCandidateNotLiveRoute(){
        val group=MiniSharedEcuCandidates.groups.single{it.key=="EDC7UC31"}
        assertTrue(group.references.map{it.maker}.containsAll(listOf("Shacman","FAW","ГАЗ")))
        assertTrue(MiniSharedEcuCandidates.forModel("Shacman","X3000").contains(group))
        assertEquals("EDC7UC31",MiniSharedEcuCandidates.key("Bosch EDC7UC31 (ММЗ Д245 Евро-3)"))
        assertNull(MiniSharedEcuCandidates.key("EDC 7 C3/C32"))
        assertNotEquals(MiniSharedEcuCandidates.key("EDC17 CV44"),MiniSharedEcuCandidates.key("EDC17 CV44 + DNOX"))
        assertFalse(MiniOemCoverageIndex.status("Shacman","X3000",2018).usable)
    }

    @Test fun groupsPreserveEverySourceAndNeverAssignAnUnknownEcu(){
        val a=MiniScanBlock(CdpJ1939Route.CAN_6_14_250.name+"/0","Двигатель",listOf("A"),true,networkSystem=TruckSystem.ENGINE)
        val b=a.copy(id=CdpJ1939Route.CAN_6_14_500.name+"/0",codes=listOf("B"))
        val oem=MiniScanBlock("MR","Двигатель",listOf("C"),true)
        val scania=MiniScanBlock("S6_00","Двигатель EMS S6",listOf("D"),true)
        val unknown=MiniScanBlock("S6_0B","ЭБУ 0B · другая версия",listOf("E"),false)
        val rows=listOf(a,b,oem,scania,unknown)
        val groups=miniReadGroups(rows)
        assertEquals(listOf(a,b,oem,scania),groups[TruckSystem.ENGINE.title])
        assertEquals(listOf(unknown),groups["Неопознанные блоки"])
        assertEquals(rows.map{it.id}.toSet(),groups.values.flatten().map{it.id}.toSet())
        assertNotEquals(a.readSourceLabel(),b.readSourceLabel())
        assertNotEquals(oem.readSourceLabel(),scania.readSourceLabel())
        assertEquals(listOf("A","B","C","D","E"),groups.values.flatten().flatMap{it.codes})
        assertEquals(TruckSystem.VEHICLE_CONTROL.title,MiniScanBlock("FR","FR",emptyList(),true).readGroup())
        assertEquals(TruckSystem.BODY.title,MiniScanBlock("GM","GM",emptyList(),true).readGroup())
        assertEquals("Обработка воздуха",MiniScanBlock("EAPU","EAPU",emptyList(),true).readGroup())
    }
}
