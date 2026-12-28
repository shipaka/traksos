package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniInternationalTypeOneTest {
    private fun truck(model:String,year:Int=2008)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker=="International"},model,year,null))
    @Test fun onlyVerifiedSingleLine(){
        val line=CdpJ1939Route.CAN_6_14_250
        for(model in listOf("7400","7600","9200i","9900i")){
            val v=truck(model)
            val read=requireNotNull(MiniNinePinRead.offer(v,false))
            assertTrue(read is MiniInternationalTypeOne)
            assertEquals(listOf(line),read.candidateLines)
            assertNull(MiniNinePinRead.offer(v,true))
            assertEquals(setOf(line),read.consume(v,true,true,true,false)?.routes)
            assertNull(read.consume(v,true,true,true,false))
            assertNull(MiniNinePinRead.offer(v,false)?.consume(v,true,true,false,false))
            assertNull(MiniNinePinRead.offer(v,false)?.consume(truck(model,2007),true,true,true,false))
            assertTrue(MiniAutoRead.networkPlan(v,listOf(line,CdpJ1939Route.CAN_6_14_500),null) is MiniAutoRead.Blocked)
        }
    }
    @Test fun noTransferToAnotherVariant(){
        assertNull(MiniInternationalTypeOne.offer(truck("9200i",2009),false))
        assertNull(MiniInternationalTypeOne.offer(truck("7400",2016),false))
        assertTrue(MiniNinePinRead.offer(truck("9900",2019),false) is MiniInternationalRead)
    }
}
