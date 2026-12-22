package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDocumentedRouteTest {
    private fun truck(model:String,year:Int,make:String="Volvo")=requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker==make},model,year,null)
    )

    @Test fun onlyConfirmedConfigurationReachesNetwork(){
        for(v in listOf(truck("VN",2013),truck("VNL",2016),truck("VHD",2020),truck("VAH",2019),
            truck("VNR Electric",2023),truck("Anthem",2021,"Mack"),truck("Granite",2024,"Mack"))){
            val scan=MiniScanState()
            val option=requireNotNull(MiniDocumentedRoute.offer(v))
            assertTrue(MiniAutoRead.resolve(v,null,scan.routes) is MiniAutoRead.Blocked)
            assertTrue(scan.useDocumentedRoute(v,option))
            assertEquals(MiniAutoRead.Network(setOf(CdpJ1939Route.CAN_3_11_250)),
                MiniAutoRead.resolve(v,null,scan.routes,scan.preferred))
            assertTrue(MiniAutoRead.resolve(v,null,scan.routes,checkOnly=true) is MiniAutoRead.Blocked)
            assertFalse(scan.useDocumentedRoute(v,option))
        }
    }

    @Test fun noTransferAcrossGenerationsOrSystems(){
        for(v in listOf(truck("FH",2018),truck("VN",2012),truck("VNL",2025),truck("VNR",2023),
            truck("VNR Electric",2024),truck("Granite",2020,"Mack"),truck("Anthem",2025,"Mack"),
            truck("VHD",2018).forSystem(TruckSystem.ENGINE))){
            assertNull(MiniDocumentedRoute.offer(v))
            assertFalse(MiniScanState().useDocumentedRoute(v,MiniDocumentedRoute.VN4))
        }
    }

    @Test fun vnlRequiresSpecificGenerationAndDoesNotBridgeGap(){
        for(year in listOf(2021,2025,2026))assertNull(MiniReadModels.exactLabel(truck("VNL",year)))
        for(year in 2022..2024){
            val base=truck("VNL",year)
            assertTrue(MiniReadModels.routes(base).isEmpty())
            assertEquals(MiniDocumentedRoute.VN5,MiniDocumentedRoute.offer(base))
            val model=requireNotNull(MiniReadModels.exactLabel(base))
            assertEquals((2022..2024).toSet(),MiniReadModels.years("Volvo",model).toSet())
            assertEquals(listOf(CdpJ1939Route.CAN_3_11_250),MiniReadModels.routes(truck(model,year)))
            assertTrue(MiniReadModels.routes(truck(model,2020)).isEmpty())
        }
        assertNull(MiniReadModels.exactLabel(truck("VNX",2023)))
        assertNull(MiniReadModels.exactLabel(truck("VNR",2023)))
    }

    @Test fun neverOverrideManualOrBusy(){
        val v=truck("VHD",2018)
        val scan=MiniScanState()
        assertFalse(scan.useDocumentedRoute(v,MiniDocumentedRoute.MACK5))
        scan.running=true
        assertFalse(scan.useDocumentedRoute(v,MiniDocumentedRoute.VN4))
        scan.running=false
        scan.routes=listOf(CdpJ1939Route.CAN_6_14_250)
        assertFalse(scan.useDocumentedRoute(v,MiniDocumentedRoute.VN4))
        assertEquals(listOf(CdpJ1939Route.CAN_6_14_250),scan.routes)
    }

    @Test fun exactModelYearSelectsOnlyDocumentedLineWithoutCablePicker(){
        val models=TruckCatalog.candidates.flatMap { make ->
            make.families.filter{it.endsWith(" · OBD13 напрямую")}.map{make.maker to it}
        }
        assertEquals(14,models.size)
        for((make,model) in models){
            val years=MiniReadModels.years(make,model)
            assertTrue(years.isNotEmpty())
            for(year in years){
                val v=truck(model,year,make)
                val routes=MiniReadModels.routes(v)
                val plan=MiniAutoRead.resolve(v,null,routes)
                assertEquals(MiniAutoRead.Network(setOf(CdpJ1939Route.CAN_3_11_250)),plan)
                assertTrue(MiniReadModels.routes(v.forSystem(TruckSystem.BRAKES)).isEmpty())
                assertTrue(MiniReadModels.routes(truck(model.substringBefore(" ·"),year,make)).isEmpty())
                assertTrue(v.journalEvents().contains("SELECTED_READ_COMPLETE"))
            }
            assertTrue(MiniReadModels.routes(truck(model,2026,make)).isEmpty())
        }
        assertTrue(MiniReadModels.routes(null).isEmpty())
        assertTrue(MiniReadModels.routes(truck("FH",2018)).isEmpty())
    }

    @Test fun allSixCandidatesAccountedForWithoutCreatingExtraTransmissions(){
        val line=CdpJ1939Route.CAN_3_11_250
        val events=MiniReadModels.planEvents(setOf(line))
        assertEquals(6,events.distinct().size)
        assertEquals(listOf("CAN_PLANNED_CAN_3_11_250"),events.filter{it.startsWith("CAN_PLANNED_")})
        assertEquals(5,events.count{it.startsWith("CAN_NOT_SELECTED_")})
        assertTrue(MiniReadModels.planEvents(CdpJ1939Route.entries.toSet()).all{it.startsWith("CAN_PLANNED_")})
    }
}
