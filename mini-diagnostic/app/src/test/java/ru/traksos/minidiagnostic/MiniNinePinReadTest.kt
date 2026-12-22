package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniNinePinReadTest {
    private fun truck(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker==make},model,year,null))
    private fun offer(v:MiniSelectedRead)=requireNotNull(MiniNinePinRead.offer(v,false))
    private val dual=listOf("Kenworth" to "T680","Kenworth" to "T880","Peterbilt" to "579")
    private val legacy=listOf("Kenworth" to "T800","Peterbilt" to "367")
    private val newer="Peterbilt" to "567"

    @Test fun narrowCrossCheckAgainstModelYearAndConnectorEvidence(){
        val rows=listOf("","app/","mini-diagnostic/app/").map{java.io.File(it+"src/main/assets/mini-can-guide.tsv")}
            .first{it.isFile}.useLines{MiniCanGuide.parse(it)}
        for(key in dual+legacy+listOf(newer)){
            val (make,model)=key
            for(year in 2012..2026){
                val v=truck(make,model,year)
                if(year<2017 && !(key in dual && year in 2014..2015)){
                    assertNull(MiniNinePinRead.offer(v,false))
                    continue
                }
                val choice=offer(v)
                val pair=if(key in legacy)"F/G" else "C/D"
                val rate=if(key in legacy || year<2017)250 else 500
                val matching=rows.single{it.make==make && it.model==model && it.diagnostic && it.pair==pair &&
                    year >= (it.start ?: 0) && year <= (it.end ?: 9999)}
                assertEquals(rate.toString(),matching.speed)
                assertTrue(choice.cableCheck.contains(pair))
                assertFalse(choice.cableCheck.contains("H/J"))
                assertEquals(1,choice.lineCount)
                assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
                val route=requireNotNull(choice.consume(v,true,true,true,false)).routes.single()
                assertEquals("6/14",route.pins)
                assertEquals(rate,route.kbps)
                assertTrue(choice.events().all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
                assertNull(choice.consume(v,true,true,true,false))
            }
        }
    }

    @Test fun staleOrIncompleteChecksNeverFallThrough(){
        val v=truck("Kenworth","T680",2020)
        assertNull(MiniNinePinRead.offer(v,true))
        assertNull(MiniNinePinRead.offer(v.forSystem(TruckSystem.ENGINE),false))
        assertNull(MiniNinePinRead.offer(truck("Kenworth","T600",2020),false))
        assertNull(MiniNinePinRead.offer(truck("Peterbilt","359",2020),false))
        assertNull(MiniNinePinRead.offer(truck("Volvo","VN",2020),false))
        assertNull(offer(v).consume(truck("Kenworth","T680",2015),true,true,true,false))
        assertNull(offer(v).consume(truck("Peterbilt","579",2020),true,true,true,false))
        for(mask in 0..15){
            if(mask==7)continue
            val c=offer(v)
            assertNull(c.consume(v,mask and 1!=0,mask and 2!=0,mask and 4!=0,mask and 8!=0))
            assertNull(c.consume(v,true,true,true,false))
        }
        val lt=truck("International","LT",2019)
        assertEquals(listOf(CdpJ1939Route.CAN_6_14_500,CdpJ1939Route.CAN_3_11_250),
            offer(lt).consume(lt,true,true,true,false)!!.routes.toList())
    }
}
