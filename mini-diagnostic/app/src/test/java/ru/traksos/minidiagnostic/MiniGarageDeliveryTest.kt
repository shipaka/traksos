package ru.traksos.minidiagnostic

import java.io.IOException
import org.junit.Assert.*
import org.junit.Test

class MiniGarageDeliveryTest {
    private val t=VehicleKind.TRUCK
    private val v=MiniGarageVehicle("truck-one","Исузу","N series","SECRET",2016)
    private val card=MiniGarageCard("owner",false,v)
    private val p=MiniDriverPlan.tk4()

    @Test fun sevenFullAndSingleBlockHaveDifferentRoundTrips(){
        val g=MiniSelectedRead.truck(t,TruckCandidate("Scania",listOf("G")),"G",2012,null)!!
        val full=MiniDriverPlan.forTruck(g)!!
        val seven=full.scaniaSeven()!!
        val single=full.onlyBlock(full.blocks().first())!!
        val keys=listOf(full,seven,single).map(::miniShortKey).toSet()
        assertEquals(3,keys.size)
        assertEquals(miniShortKey(full)+"|PGR7",miniShortKey(seven))
        val found=resolveMarks(keys)
        assertEquals(keys,found.map(::miniShortKey).toSet())
        assertEquals(1,found.count{it.pgrSeven})
        assertEquals(1,found.count{it.block!=null})
    }
    @Test fun twoMatchingVehiclesAndOldPlainMarkNeverGuessTheTarget(){
        val second=card.copy(vehicle=v.copy(id="truck-two",plate="OTHER"))
        val plain=miniBookmarkKey(p,null)
        val a=miniBookmarkKey(p,card)
        val b=miniBookmarkKey(p,second)
        assertEquals(miniShortKey(p),plain)
        assertEquals(plain,miniFavoritePlan(a))
        assertNotEquals(a,b)
        assertFalse(listOf(v.id,v.plate,card.owner).any{a.contains(it)})
        val marks=miniResolveFavorites(setOf(plain,a,b),listOf(p),listOf(second,card),"owner")
        assertEquals(card,marks.single{it.saved==a}.card)
        assertEquals(second,marks.single{it.saved==b}.card)
        assertNull(marks.single{!it.bound}.card)
    }
    @Test fun unconfirmedMarksStayUnboundUntilTheCorrectCardReturns(){
        val key=miniBookmarkKey(p,card)
        fun lookup(cards:List<MiniGarageCard>,owner:String="owner")=
            miniResolveFavorites(setOf(key),listOf(p),cards,owner).single()
        assertTrue(lookup(emptyList()).bound)
        assertNull(lookup(emptyList()).card)
        assertNull(lookup(listOf(card,card)).card)
        assertNull(lookup(listOf(card),"another").card)
        assertNull(lookup(listOf(card.copy(owner="another")),"another").card)
        assertNull(lookup(listOf(card.copy(trailer=true))).card)
        assertNull(lookup(listOf(card.copy(vehicle=v.copy(model="F")))).card)
        assertNull(lookup(listOf(card.copy(vehicle=v.copy(year=2017)))).card)
        val changed=card.copy(vehicle=v.copy(plate="REISSUED"))
        assertEquals(changed,lookup(listOf(changed)).card)
        assertTrue(miniResolveFavorites(setOf(key),listOf(p,p),listOf(card),"owner").isEmpty())
    }
    @Test fun cacheOnlySurvivesTemporaryFailureAndNeverCrossesAccountsOrVehicleKinds(){
        val cache=MiniGarageMemory()
        fun refresh()=cache.update("owner",t,cache.begin(t),100L,listOf(v))
        fun fail(ex:Throwable)=cache.failure("owner",t,cache.begin(t),200L,ex)
        assertEquals(listOf(card),refresh())
        assertEquals(listOf(card),fail(IOException()))
        for(code in listOf(408,429,503))assertEquals(listOf(card),fail(MiniPrivateHistory.MiniHttpFailure(code)))
        assertTrue(cache.cached("another",t,200L).isEmpty())
        assertTrue(cache.cached("owner",VehicleKind.TRAILER,200L).isEmpty())
        assertTrue(cache.cached("owner",t,99L).isEmpty())
        assertTrue(cache.cached("owner",t,1_800_101L).isEmpty())
        for(code in listOf(401,403,404)){
            refresh()
            assertTrue(fail(MiniPrivateHistory.MiniHttpFailure(code)).isEmpty())
            assertTrue(fail(IOException()).isEmpty())
        }
    }
    @Test fun invalidatedAndOutOfOrderRequestsCannotRestoreOldAssignments(){
        val cache=MiniGarageMemory()
        val token=cache.begin(t)
        cache.update("owner",t,cache.begin(t),1L,emptyList())
        assertTrue(cache.update("owner",t,token,2L,listOf(v)).isEmpty())
        val next=cache.begin(t)
        cache.clear()
        assertTrue(cache.update("owner",t,next,3L,listOf(v)).isEmpty())
        assertTrue(cache.cached("owner",t,4L).isEmpty())
    }
    @Test fun interruptedAttemptKeepsCodesAndWithdrawsCleanStatus(){
        val attempt=MiniAttemptRows()
        val hit=MiniScanBlock("1","Двигатель",listOf("4106"),true)
        val ok=MiniScanBlock("2","Тормоза",emptyList(),true,activeResult="нет")
        attempt.observe(listOf(hit))
        attempt.observe(listOf(ok))
        val output=attempt.finish(listOf(hit.copy(codes=emptyList(),complete=false)),true)
        assertEquals(listOf("4106"),output.first().codes)
        assertFalse(output.any{it.complete})
        assertNotEquals("нет",output.last().activeResult)
        assertEquals(AutocomRecordedOutcome.PARTIAL,miniLiveSummary(output,true,false).outcome)
        assertTrue(MiniAttemptRows().finish(emptyList(),true).isEmpty())
        assertEquals(listOf(hit,ok),attempt.finish(listOf(hit),false))
    }
    @Test fun delayedSaveNeverWritesIntoAnotherVehicleEvenWithoutAFieldVisit(){
        val search=MiniDriverSearch()
        search.select(p)
        val first=search.resultTag
        assertTrue(search.acceptsMessage(first))
        search.nextVehicle()
        assertFalse(search.acceptsMessage(first))
        search.select(p)
        assertFalse(search.acceptsMessage(first))
    }
    @Test fun aBatchOfRejectedEntriesCannotStarveLaterReportsOrChangeIds(){
        val ids=(1..100).map{it.toString()}
        for(limit in listOf(15,40)){
            val first=miniDeliveryBatch(ids,null,limit){it}
            val next=miniDeliveryBatch(ids,first.last(),limit){it}
            assertEquals(ids.take(limit*2),first+next)
            assertEquals(first,miniDeliveryBatch(ids,"gone",limit){it})
            assertEquals(listOf("100","1","2"),miniDeliveryBatch(ids,"99",3){it})
            assertEquals(listOf("1"),miniDeliveryBatch(listOf("1"),"1",limit){it})
            assertTrue(miniDeliveryBatch(emptyList<String>(),null,limit){it}.isEmpty())
        }
        assertTrue(listOf(400,409,413,422).all(::miniRecordRejected))
        assertFalse(listOf(401,403,404,408,429,500,503).any(::miniRecordRejected))
    }
}
