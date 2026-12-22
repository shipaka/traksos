package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAutocomMatrixTest {
    private fun truck(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCatalog.candidates.single{it.maker==make},model,year,null))
    @Test fun allKeysAndAddressBoundaries(){
        val m=MiniAutocomMatrix
        assertEquals(640,m.rows.sumOf{it.count})
        assertEquals(636,listOf("Scania","Volvo","Renault Trucks","MAN","Mercedes-Benz").sumOf{MiniAutoRead.candidates(it)})
        assertEquals(4,m.rows.filter{it.state=="excluded"}.sumOf{it.count})
        assertEquals("2AA",m.rows.single{it.state=="conflict"}.id)
        assertEquals(32,m.shared.size)
        assertEquals(29,m.shared.map{it.second}.distinct().size)
        assertEquals(38,m.scania.values.sum())
        assertEquals(24,m.scania.size)
        assertTrue(ScaniaS6.addresses().containsAll(m.scania.keys))
        assertEquals(27,(ScaniaS6.addresses().take(7)+m.scania.keys).distinct().size)
    }
    @Test fun dualNeedsMatchingEquipment(){
        val v=truck("Shacman","X6000",2024)
        fun offer()=requireNotNull(MiniAutocomMatrix.card(v,emptyList()))
        assertNull(offer().consume(v,true,false,true,false))
        assertNull(offer().consume(v,true,true,false,false))
        val x=truck("Shacman","X5000",2024)
        assertNull(MiniAutocomMatrix.card(x,emptyList()))
        assertNull(offer().consume(x,true,true,true,false))
        assertNull(MiniAutocomMatrix.dual(v.forSystem(TruckSystem.BRAKES)))
        val once=offer()
        assertEquals(listOf("6E","3B"),once.consume(v,true,true,true,false)!!.routes.map{
            assertEquals(500,it.kbps)
            it.routeCode
        })
        assertNull(once.consume(v,true,true,true,false))
    }
    @Test fun activeOnlyNeedsAnAnswerFromEverySelectedNetwork(){
        val v=truck("MAN","TGX",2018)
        val a=CdpJ1939Route.CAN_6_14_500
        val b=CdpJ1939Route.CAN_3_11_250
        val chosen=linkedSetOf(a,b)
        val events=MiniNinePinRead.verifiedLines(v,false,chosen.toList())!!.events()
        fun row(r:CdpJ1939Route)=MiniScanBlock(r.name+"/0","EMS",emptyList(),true,
            networkSystem=TruckSystem.ENGINE,activeResult="0")
        fun answer(vararg rows:MiniScanBlock)=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",blocks=rows.toList())
        val ok=answer(row(b),row(a))
        assertTrue(v.networkSuggestion(chosen,events,ok).isEmpty())
        assertTrue(v.networkSuggestion(chosen,events,answer(row(a)),false).isEmpty())
        val hint=v.networkSuggestion(chosen,events,ok,false)
        assertEquals(chosen.toList(),hint)
        assertEquals(events,MiniAutocomMatrix.card(v,hint)!!.events())
        assertNull(MiniAutocomMatrix.card(v,emptyList()))
        assertNull(MiniAutocomMatrix.card(v,listOf(CdpJ1939Route.CAN_11_12_250)))
    }
}
