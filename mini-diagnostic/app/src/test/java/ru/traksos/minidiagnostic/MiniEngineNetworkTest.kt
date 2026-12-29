package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniEngineNetworkTest {
    private val a=CdpJ1939Route.CAN_6_14_250
    private val b=CdpJ1939Route.CAN_6_14_500
    private val other=CdpJ1939Route.CAN_3_11_250
    private fun truck(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker==make},model,year,null))
    @Test fun exactEquipmentRoutesAndConsent(){
        val rows=MiniEngineNetwork.entries
        assertEquals(21,rows.distinctBy{it.make to it.model}.size)
        for(r in rows){
            val expected=if(r.typeOne)listOf(a) else listOf(a,b)
            val maker=TruckCatalog.candidates.single{it.maker==r.make}
            assertTrue(miniCatalogMakeAvailable(MiniReadBranch.NETWORK,maker))
            assertTrue(miniCatalogModelAvailable(MiniReadBranch.NETWORK,r.make,r.model))
            for(year in r.years){
                val v=truck(r.make,r.model,year)
                val offer=requireNotNull(MiniSelectedSae.offer(v))
                assertEquals(expected,offer.routes)
                assertTrue(offer.note.contains(r.equipment))
                assertTrue(MiniSelectedSae.requiresDocumentDialog(v,MiniReadBranch.NETWORK))
                assertFalse(MiniSelectedSae.requiresDocumentDialog(v,MiniReadBranch.OEM))
                assertTrue(miniGuidedReadAllowed(MiniReadBranch.NETWORK,v))
                assertFalse(offer.allows(listOf(a),false,false))
                assertFalse(offer.allows(listOf(a,b),true,false))
                assertFalse(offer.allows(listOf(other),true,false))
                assertTrue(MiniAutoRead.networkPlan(v,listOf(other),null) is MiniAutoRead.Blocked)
                assertTrue(MiniAutoRead.networkPlan(v,listOf(a,b),null) is MiniAutoRead.Blocked)
                assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
                for(line in expected){
                    assertTrue(offer.allows(listOf(line),true,false))
                    val plan=MiniAutoRead.networkPlan(v,listOf(line),other) as MiniAutoRead.Network
                    assertEquals(setOf(line),plan.routes)
                }
                if(r.typeOne)assertTrue(MiniAutoRead.networkPlan(v,listOf(b),null) is MiniAutoRead.Blocked)
            }
            assertNull(MiniEngineNetwork.find(truck(r.make,r.model,r.years.first-1)))
        }
    }
    @Test fun axleRolesOnlyFromSource(){
        for(sa in 12..14)assertEquals(TruckSystem.BRAKES,miniScanSystem(sa))
        for(sa in 20..22)assertEquals(TruckSystem.SUSPENSION,miniScanSystem(sa))
        for(sa in listOf(18,19,254))assertEquals(TruckSystem.UNKNOWN,miniScanSystem(sa))
        assertNull(MiniEngineNetwork.find(truck("МАЗ","4380",2020)))
    }
    @Test fun neverInferFromAPrefix(){
        for((make,model) in listOf("МАЗ" to "5440В9","МАЗ" to "5440","ГАЗ" to "ГАЗон NEXT City","КамАЗ" to "5490"))
            assertNull(MiniEngineNetwork.find(truck(make,model,2020)))
    }
}
