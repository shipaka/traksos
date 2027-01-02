package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJourneyTest {
    @Test fun noRawWireAndBoundedTimeline(){
        var time=0L
        val trace=MiniTrace{time++}
        trace.add(MiniTap.AUTO)
        trace.wire(true,"*65B_6E_250".toByteArray())
        trace.wire(false,"PRIVATE_DATA".toByteArray())
        trace.wire(true,"not a command".toByteArray())
        val first=trace.snapshot()
        assertEquals("65B",first[1].command)
        assertNull(first[2].command)
        assertNull(first[3].command)
        assertFalse(first.toString().contains("PRIVATE_DATA"))
        repeat(650){trace.add(MiniTap.RX,8)}
        trace.add(MiniTap.CANCELLED)
        val result=trace.snapshot()
        assertEquals(512,result.size)
        assertEquals(MiniTap.TRUNCATED,result[510].action)
        assertEquals(MiniTap.CANCELLED,result.last().action)
        assertTrue(result.zipWithNext().all{it.first.ms<=it.second.ms})
    }
    @Test fun neverCallSilenceClean(){
        val ok=MiniScanBlock("1","Двигатель",listOf("4106"),true)
        val silent=MiniScanBlock("2","Тормоза",emptyList(),false)
        val link=MiniScanBlock("3","Прицеп",emptyList(),true,linkOnly=true)
        fun status(vararg r:MiniScanBlock)=miniLiveSummary(r.toList(),false,true).outcome
        assertEquals(AutocomRecordedOutcome.REJECTED,status())
        assertEquals(AutocomRecordedOutcome.REJECTED,status(silent))
        assertEquals(AutocomRecordedOutcome.PARTIAL,status(link))
        assertEquals(AutocomRecordedOutcome.PARTIAL,status(ok,link.copy(complete=false)))
        val mixed=miniLiveSummary(listOf(ok,link),false,true)
        assertEquals(AutocomRecordedOutcome.DECODED,mixed.outcome)
        assertEquals("Прочитано блоков · 1",mixed.details.first())
        assertTrue(mixed.details[1].contains("Только связь"))
        assertEquals(AutocomRecordedOutcome.PARTIAL,status(ok,silent))
        assertEquals(AutocomRecordedOutcome.PARTIAL,miniLiveSummary(listOf(ok),false,false).outcome)
        assertEquals(AutocomRecordedOutcome.DECODED,status(ok))
        assertTrue(miniLiveSummary(listOf(ok),false,true).details.last().contains("4106"))
    }
    @Test fun aMissingEarlierStageIsStillPartialAfterTheLastStageReplies(){
        val row=MiniScanBlock("SA_3","Коробка передач",listOf("4106"),true)
        val partial=miniLiveSummary(listOf(row),failed=false,finished=true,missingStepData=true)
        assertEquals(AutocomRecordedOutcome.PARTIAL,partial.outcome)
        assertTrue(partial.details.first().contains("Часть результатов"))
        assertTrue(partial.details.last().contains("4106"))
        assertEquals(AutocomRecordedOutcome.REJECTED,miniLiveSummary(emptyList(),false,true,true).outcome)
    }
    @Test fun scopeAndBookmarkDoNotStoreThePlate(){
        val v=MiniGarageVehicle("id","Исузу","N series","SECRET",2016)
        val card=MiniGarageCard("owner",false,v)
        val plan=MiniDriverPlan.tk4()
        assertTrue(miniMatches(card,plan))
        assertFalse(miniMatches(card.copy(vehicle=v.copy(year=2017)),plan))
        assertFalse(miniMatches(card.copy(vehicle=v.copy(brand="Scania")),plan))
        assertFalse(miniMatches(card,MiniDriverPlan.trailer(true)))
        assertFalse(miniShortKey(plan).contains(v.plate))
        assertNotEquals(miniShortKey(MiniDriverPlan.trailer(true)),miniShortKey(MiniDriverPlan.trailer(false)))
        val flow=MiniDriverSearch()
        flow.garage=card
        flow.select(plan)
        assertFalse(flow.running)
        assertEquals(MiniSearchPage.REVIEW,flow.page)
        flow.nextVehicle()
        assertNull(flow.garage)
        assertNull(flow.selected)
        assertEquals(MiniSearchPage.KIND,flow.page)
    }
    @Test fun masterFiltersNeverRewriteCommands(){
        val entry=MiniReadCommands.Entry(MiniDriverPlan.isuzuFNetwork(),CdpJ1939Route.entries.flatMap{
            MiniReadCommands.routes(MiniDriverStep.Network(it,"test"))
        })
        val list=listOf(entry)
        for(route in CdpJ1939Route.entries){
            val hit=miniFilterRoutes(list,route.kbps,route.pins).single()
            assertSame(entry.plan,hit.plan)
            assertEquals(route.initCommand,hit.routes.single().commands.first())
            assertTrue(hit.routes.single() in entry.routes)
        }
        assertTrue(miniFilterRoutes(list,125,null).isEmpty())
    }
}
