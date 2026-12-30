package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ScaniaPgrSevenTest {
    @Rule @JvmField val folder=TemporaryFolder()
    private val targets=listOf("00","0B","17","2F","30","1E","27")
    private val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Scania",listOf("G")),"G",2012,null)!!

    @Test fun onlyExactFullVehicleCanOfferGroup(){
        val base=MiniDriverPlan.forTruck(vehicle)!!
        val group=base.scaniaSeven()!!
        assertTrue(group.current())
        assertFalse(base.pgrSeven)
        assertTrue(group.blocks().isEmpty() && group.extra.isEmpty())
        assertEquals(listOf(MiniDriverStep.Scania),group.primary)
        assertNull(base.onlyBlock(base.blocks().first())?.scaniaSeven())
        assertNull(MiniDriverPlan.trailer(true).scaniaSeven())
        assertFalse(ScaniaS6.acceptsAddress("PGR7"))
        assertTrue(runCatching { vehicle.scaniaJournalEvents("00",true) }.isFailure)
        assertEquals("SCANIA_ROUTES_27",vehicle.scaniaJournalEvents(null).last())
        assertEquals("SCANIA_ROUTES_1",vehicle.scaniaJournalEvents("00").last())
    }

    private class Port(var failure:String="",var noId:Boolean=false):ScaniaS6.Link {
        var address=""
        val opened=mutableListOf<String>()
        val requested=mutableListOf<String>()
        override fun ask(cmd:String):String=when{
            cmd.startsWith("*66A_") -> {
                check(address.isEmpty())
                address=cmd.substring(15,17)
                check(cmd=="*66A_1_250_18DA"+address+"FA_18DAFA"+address+"_000_0")
                opened.add(address)
                "*256"
            }
            cmd=="*203" -> if(address.isEmpty())"*0 2400" else "*1 2400"
            cmd=="*20A" -> "*CDP+"
            cmd=="*200" -> "*123456"
            cmd=="*201" -> "*3201"
            cmd=="*60b" -> "*128"
            cmd=="*60bc" -> "*121"
            cmd=="*608_1A_80" -> if(noId)"*255" else "*90 128 65 66 67 68"
            cmd=="*608_17_FF_FF" -> {
                requested.add(address)
                if(address=="00" || address==failure)"*87 1 16 10 231 1 32 9 10 12 88 41" else "*87 0"
            }
            cmd=="*607" -> if(address==failure)"*!" else {address="";"*1"}
            else -> error(cmd)
        }
    }

    @Test fun exactSevenAndHistoryAgreeWithoutAnEighthRoute(){
        val journal=AutocomLocalJournal(folder.newFolder())
        var time=0L
        val s=journal.begin("scaniaS6",1234567L){time++}
        vehicle.scaniaJournalEvents(null,true).forEach{s.event(it)}
        s.event("SPP_CONNECTED")
        val port=Port()
        val r=MiniScaniaRead.readScope(null,true,{cmd->
            s.bytes("TX_ATTEMPT",(cmd+"\r").toByteArray())
            s.event("TX_OK")
            port.ask(cmd).also{s.bytes("RX",(it+"\r").toByteArray())}
        },{s.event(it)}){_,_->}
        assertEquals(targets,port.opened)
        assertEquals(targets,port.requested)
        assertEquals(7,r.blocks.count{it.responded && it.complete})
        assertEquals(6,r.blocks.count{it.codes.isEmpty()})
        assertTrue(journal.end(s,"SPP_CONNECTED",""))
        val log=journal.readingFiles().single().readText()
        val replay=MiniFamilyHistory.scania(log)!!
        assertTrue(replay.clean && replay.fullyReplayed)
        assertEquals(r.blocks,replay.blocks)
        for(bad in listOf(log.replace("S6_GROUP_PGR7","S6_UNKNOWN"),
            log.replace("SCANIA_ROUTES_7","SCANIA_ROUTES_27"),
            log.replace("S6_GROUP_PGR7","S6_TARGET_00"))){
            assertFalse(MiniFamilyHistory.scania(bad)!!.clean)
        }
    }

    @Test fun interruptionRetainsCodesAndDoesNotAdvance(){
        val port=Port(failure="0B")
        val events=mutableListOf<String>()
        val r=MiniScaniaRead.readScope(null,true,port,{events.add(it)}){_,_->}
        assertEquals(targets.take(2),port.opened)
        assertEquals(MiniBenchOutcome.FAILED,r.outcome)
        assertTrue(r.blocks.first().complete)
        assertFalse(r.blocks.last().complete)
        assertTrue(r.blocks.last().codes.isNotEmpty())
        assertTrue("S6_INTERRUPTED" in events)
    }

    @Test fun noIdentificationNeverSendsListOrClaimsZeroCodes(){
        val port=Port(noId=true)
        val r=MiniScaniaRead.readScope(null,true,port,{}){_,_->}
        assertEquals(targets,port.opened)
        assertTrue(port.requested.isEmpty())
        assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,r.outcome)
        assertTrue(r.blocks.none{it.complete})
    }
}
