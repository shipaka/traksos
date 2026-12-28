package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniShacmanReadTest {
    private val a=CdpJ1939Route.CAN_6_14_250
    private val b=CdpJ1939Route.CAN_6_14_500
    private val t=CdpJ1939Route.CAN_3_11_500
    private val third=CdpJ1939Route.CAN_11_12_250
    private fun truck(model:String,year:Int=2023)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker=="Shacman"},model,year,null))
    private fun offer(model:String)=requireNotNull(MiniSelectedSae.offer(truck(model)))

    @Test fun onlyDocumentedEquipment(){
        for(m in listOf("F3000","X3000","X5000","X6000")){
            val v=truck(m)
            assertTrue(MiniSelectedSae.requiresDocumentDialog(v,MiniReadBranch.NETWORK))
            assertFalse(MiniSelectedSae.requiresDocumentDialog(v,MiniReadBranch.OEM))
            assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(v.make,m,v.year))
            assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
            assertFalse(offer(m).allows(listOf(b),false,false))
        }
        assertNull(MiniShacmanRead.offer(truck("X3000",2022)))
        assertNull(MiniShacmanRead.offer(truck("F2000")))
        assertNull(MiniShacmanRead.offer(truck("X3000 рестайлинг")))
        assertEquals(listOf(b),offer("X5000").automaticRoutes())
        assertFalse(offer("X5000").allows(listOf(a),true,false))
        assertTrue(offer("X3000").automaticRoutes().isEmpty())
        assertFalse(offer("X3000").allows(listOf(t),true,false))
        assertTrue(offer("F3000").allows(listOf(third),true,false))
        assertFalse(offer("F3000").allows(listOf(b,third),true,false))
    }

    @Test fun sxIndexDoesNotSubstituteForEngineOrCable(){
        for(model in listOf("SX32586V384","SX32586V385","SX33186V366")){
            val v=truck(model)
            val candidate=requireNotNull(MiniConnectionCatalog.plan(v).sae)
            assertTrue(candidate.note.contains("WP12.430E50"))
            assertTrue(candidate.note.contains("EDC17CV44"))
            assertEquals(listOf(a,b),candidate.routes)
            assertTrue(candidate.automaticRoutes().isEmpty())
            assertFalse(candidate.allows(listOf(a,b),true,false))
            assertTrue(MiniConnectionCatalog.network(v))
            assertFalse(MiniConnectionCatalog.oem(v))
            assertNull(MiniShacmanRead.offer(truck(model,2024)))
            assertTrue(MiniAutoRead.networkPlan(v,listOf(third),null) is MiniAutoRead.Blocked)
        }
        for(model in listOf("SX33186W366C","SX4256NV324","SX 331","SX 425")){
            assertNull(MiniShacmanRead.offer(truck(model)))
        }
    }

    @Test fun directAndAdaptedAreSeparateSessions(){
        val x=offer("X6000")
        assertTrue(x.allows(listOf(b,t),true,false))
        assertTrue(x.allows(listOf(a),true,false))
        assertFalse(x.allows(listOf(a,t),true,false))
        assertEquals(listOf(a),x.toggle(listOf(b,t),a,true))
        assertEquals(listOf(t),x.toggle(listOf(a),t,true))
        assertEquals(listOf(t,b),x.toggle(listOf(t),b,true))
        val v=truck("X6000")
        for(branch in listOf(MiniReadBranch.AUTO,MiniReadBranch.NETWORK)){
            assertTrue(branch.resolve(v,null,listOf(a,t),null,false) is MiniAutoRead.Blocked)
            assertEquals(MiniAutoRead.Network(setOf(b,t)),branch.resolve(v,null,listOf(b,t),null,false))
        }
        assertTrue(MiniGenericJ1939.sharedPin(listOf(b,t,third)))
        assertFalse(MiniGenericJ1939.sharedPin(listOf(b,third)))
        assertFalse(MiniGenericJ1939.sharedPin(listOf(b,t)))
    }
}
