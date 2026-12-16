package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDmObservationHistoryTest {
    private fun snapshot(id:String,time:Long,vararg codes:Int,source:Int=0,vehicle:String="truck-a",system:TruckSystem=TruckSystem.ENGINE,kind:TruckDmKind=TruckDmKind.ACTIVE)=
        MiniDmSnapshot(vehicle,system,id,time,TruckDm(kind,source,listOf(0,0),
            codes.map{TruckDtc(it,1,1,false,listOf(0,0,0,0))},codes.isEmpty()))

    @Test fun comparesOnlySameCompleteSource(){
        val before=snapshot("one",1L,100,200)
        val after=snapshot("two",2L,200,300)
        val result=MiniDmObservationHistory.compare(before,after)!!
        assertEquals(listOf(MiniDmCodeKey(100,1)),result.notSeenAfter)
        assertEquals(listOf(MiniDmCodeKey(200,1)),result.remained)
        assertEquals(listOf(MiniDmCodeKey(300,1)),result.added)
        assertNull(MiniDmObservationHistory.compare(before,snapshot("two",2L,source=1)))
        assertNull(MiniDmObservationHistory.compare(before,snapshot("two",2L,vehicle="truck-b")))
        assertNull(MiniDmObservationHistory.compare(before,snapshot("two",2L,system=TruckSystem.BRAKES)))
        assertNull(MiniDmObservationHistory.compare(before,snapshot("two",2L,kind=TruckDmKind.PREVIOUS)))
        assertNull(MiniDmObservationHistory.compare(after,before))
        assertNull(MiniDmObservationHistory.compare(before,before))
    }
    @Test fun explicitEmptyResponseCanBeComparedButUnknownLegacyCannot(){
        val before=snapshot("one",1L,100)
        val empty=snapshot("two",2L)
        assertEquals(listOf(MiniDmCodeKey(100,1)),MiniDmObservationHistory.compare(before,empty)!!.notSeenAfter)
        val unknown=empty.copy(dm=empty.dm.copy(explicitNoCodes=false,codes=listOf(TruckDtc(null,1,null,true,listOf(1,2,3,4)))))
        assertNull(MiniDmObservationHistory.compare(before,unknown))
        assertNull(MiniDmObservationHistory.compare(before,empty.copy(dm=empty.dm.copy(explicitNoCodes=false))))
    }
}
