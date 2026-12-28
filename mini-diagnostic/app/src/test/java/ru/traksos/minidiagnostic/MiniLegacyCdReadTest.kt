package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniLegacyCdReadTest {
    private fun truck(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker==make},model,year,null))

    @Test fun exactCableAndSingleAttempt(){
        val line=CdpJ1939Route.CAN_6_14_250
        for((make,model) in listOf("Volvo" to "VNL","Volvo" to "VNM","Mack" to "Granite","Mack" to "Titan")){
            val years=if(make=="Volvo")2006..2012 else 2017..2017
            for(year in years){
                val v=truck(make,model,year)
                val read=requireNotNull(MiniNinePinRead.offer(v,false))
                assertTrue(read is MiniLegacyCdRead)
                assertEquals(listOf(line),MiniSelectedSae.offer(v)?.automaticRoutes())
                assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(make,model,year))
                assertNull(MiniNinePinRead.offer(v,true))
                assertNull(MiniLegacyCdRead.offer(v.forSystem(TruckSystem.ENGINE)))
                assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
                assertNull(MiniNinePinRead.offer(v,false)?.consume(v,true,true,false,false))
                assertEquals(setOf(line),read.consume(v,true,true,true,false)?.routes)
                assertNull(read.consume(v,true,true,true,false))
                for(branch in listOf(MiniReadBranch.AUTO,MiniReadBranch.NETWORK)){
                    for(wrong in listOf(CdpJ1939Route.CAN_3_11_250,CdpJ1939Route.CAN_6_14_500)){
                        assertTrue(branch.resolve(v,null,listOf(wrong),null,false) is MiniAutoRead.Blocked)
                        assertTrue(branch.resolve(v,null,listOf(line,wrong),null,false) is MiniAutoRead.Blocked)
                    }
                }
            }
            for(year in listOf(years.first-1,years.last+1))assertNull(MiniLegacyCdRead.offer(truck(make,model,year)))
        }
    }
}
