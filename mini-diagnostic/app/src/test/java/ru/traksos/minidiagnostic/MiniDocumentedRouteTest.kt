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
}
