package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ScaniaTruckPassTest {
    private val eight = listOf("00","0B","17","2F","30","1E","27","19")
    private val direct = eight + listOf("03","10","DC")

    private class Fake(val list:String="*87 0",val close:String="*1",
                       val status:String="*1 2400",val identity:String="*90 128 65 66 67 68",
                       val opened:String="*256",val reserveId:String?=null,val badIdle:Boolean=false) {
        val sent=mutableListOf<String>()
        val log=StringBuilder("START UTC_EPOCH_MS=1 MODE=scaniaS6\n1 EVENT SPP_CONNECTED\n")
        var active=false
        fun hex(s:String)=(s+"\r").toByteArray().joinToString(" "){(it.toInt() and 255).toString(16).padStart(2,'0').uppercase()}
        fun reply(cmd:String):String {
            sent+=cmd
            val reply=when {
                cmd.startsWith("*66A_") -> {active=opened=="*256"; opened}
                cmd=="*203" -> if(active || badIdle && "*607" in sent)status else "*0 2400"
                cmd=="*20A" -> "*CDP+"
                cmd=="*200" -> "*123456"
                cmd=="*201" -> "*3201"
                cmd=="*60b" -> "*128"
                cmd=="*60bc" -> "*121"
                cmd=="*608_1A_80" -> if(ScaniaS6.VIS_RESERVE in sent)reserveId ?: identity else identity
                cmd=="*608_17_FF_FF" -> list
                cmd=="*607" -> {active=false;close}
                else -> error(cmd)
            }
            log.append("2 TX_ATTEMPT "+hex(cmd)+"\n2 EVENT TX_OK\n2 RX "+hex(reply)+"\n")
            return reply
        }
        fun run(pass:ScaniaS6.Pass,id:String?=null):MiniBenchResult {
            val r=MiniScaniaRead.live(id,pass,::reply,{ log.append("2 EVENT "+it+"\n") }){_,_->}
            log.append("3 END "+r.outcome.name+" | SELECTED Выбор машины\n")
            return r
        }
    }

    @Test fun plansAreScopedAndCannotBeRetargeted() {
        val v=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Scania",listOf("G")),"G",2011,null)!!
        val plan=MiniDriverPlan.forTruck(v)!!
        assertEquals(26,plan.blocks().size)
        assertFalse(plan.blocks().any{it.scaniaAddress=="21"})
        val short=plan.eight()!!
        assertTrue(plan.onlyBlock(short)!!.current())
        assertNull(plan.onlyBlock(short.copy(scaniaAddress="00")))
        assertEquals(direct.toSet(),ScaniaS6.addresses().filter{plan.directChoice(it)!=null}.toSet())
        for(id in direct)assertTrue(plan.onlyBlock(plan.directChoice(id)!!)!!.current())
        assertNull(plan.onlyBlock(plan.directChoice("00")!!.copy(scaniaAddress="21")))
        assertTrue("SCANIA_ROUTES_8" in v.scaniaJournalEvents(null,ScaniaS6.Pass.EIGHT))
        assertTrue("SCANIA_ROUTES_26" in v.scaniaJournalEvents(null,ScaniaS6.Pass.TRUCK))
    }

    @Test fun mergedOperatorChoicesKeepDistinctScopesAndDoNotEnableDirectReadsForDrivers() {
        val v=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Scania",listOf("G")),"G",2011,null)!!
        val full=MiniDriverPlan.forTruck(v)!!
        val seven=full.scaniaSeven()!!
        val short=full.onlyBlock(full.eight()!!)!!
        val regular=full.onlyBlock(full.blocks().first())!!
        val direct=full.onlyBlock(full.directChoice("00")!!)!!
        assertEquals(5,listOf(full,seven,short,regular,direct).map{miniShortKey(it)}.distinct().size)
        assertTrue(listOf(full,seven,short,regular).all{it.permitted(false)})
        assertTrue(direct.permitted(true))
        assertFalse(direct.permitted(false))
        assertFalse(direct.copy(block=direct.block!!.copy(scaniaAddress="21")).current())
        assertNull(seven.eight())
        assertNull(short.scaniaSeven())
        assertEquals("SCANIA_ROUTES_7",v.scaniaJournalEvents(null,seven.scaniaPass).last())
        assertEquals("SCANIA_ROUTES_8",v.scaniaJournalEvents(null,short.scaniaPass).last())
        assertEquals("SCANIA_ROUTES_26",v.scaniaJournalEvents(null,full.scaniaPass).last())
        assertEquals(5000L,MiniScaniaRead.timeoutMs(seven.scaniaPass,"*608_1A_80"))
        assertEquals(12000L,MiniScaniaRead.timeoutMs(short.scaniaPass,"*608_1A_80"))
    }
    @Test fun noArchiveOrUnsupportedRouteInLive() {
        for((pass,id) in listOf(ScaniaS6.Pass.ARCHIVE to null,ScaniaS6.Pass.TRUCK to "21",
            ScaniaS6.Pass.DIRECT to "21",ScaniaS6.Pass.DIRECT to null,
            ScaniaS6.Pass.DIRECT to "F3",ScaniaS6.Pass.EIGHT to "00")){
            val f=Fake()
            assertThrows(IllegalArgumentException::class.java){ f.run(pass,id) }
            assertTrue(f.sent.isEmpty())
        }
    }

    @Test fun recordedAndFullOrdersAndReplay() {
        for(pass in listOf(ScaniaS6.Pass.EIGHT,ScaniaS6.Pass.TRUCK)){
            val ids=if(pass==ScaniaS6.Pass.EIGHT)eight else ScaniaS6.addresses().filter{it!="21"}
            val f=Fake()
            val r=f.run(pass)
            assertEquals(ids.map{ScaniaS6.openingForAddress(it)},f.sent.filter{it.startsWith("*66A_")})
            assertEquals(ids.size,r.blocks.count{it.complete})
            assertEquals(ids.size,f.sent.count{it=="*607"})
            val replay=requireNotNull(MiniFamilyHistory.scania(f.log.toString()))
            assertTrue(replay.fullyReplayed)
            assertEquals(ids.map{"S6_"+it},replay.blocks.map{it.id})
        }
    }

    @Test fun explicitSingleReadAndHistoryNeverInventAProfile() {
        for(id in direct) {
            val f=Fake("*87 1 16 10 231 1 32 9 10 12 88 41")
            val r=f.run(ScaniaS6.Pass.DIRECT,id)
            assertEquals(listOf("*66A_1_250_18DA"+id+"FA_18DAFA"+id+"_000_0","*203","*608_17_FF_FF","*607"),f.sent.drop(11))
            val b=r.blocks.single()
            assertTrue(b.responded && b.complete && b.codes.single().contains("4106"))
            assertNull(b.ecuIdentity)
            assertNull(b.oemReference)
            val h=MiniFamilyHistory.scania(f.log.toString())!!
            assertTrue(h.fullyReplayed)
            assertEquals(b.codes,h.blocks.single().codes)
            assertNull(h.reference(h.blocks.single()))
        }
    }

    @Test fun visOnlyFallsBackAfterTheFirstNoDataFrameAndReplaysTheActualPair(){
        val reserve="*66A_1_250_1CDA1EFA_1CDAFA1E_000_0"
        assertEquals(reserve,ScaniaS6.VIS_RESERVE)
        assertTrue(miniProfileData.any{it.contains("Scania|8hdscavis_1|2|1CDAFA1E|6A_1_250_1CDA1EFA_*|")})
        val f=Fake(identity="*255",reserveId="*90 128 65 66 67 68",list="*87 1 16 10 231 1 32 9 10 12 88 41")
        val row=f.run(ScaniaS6.Pass.TRUCK,"1E").blocks.single()
        assertEquals("S6_1E",row.id)
        assertTrue(row.complete)
        val channel="1CDA1EFA → 1CDAFA1E · 250 кбит/с"
        assertEquals(channel,row.originAt(0)?.channel)
        val first=f.sent.take(11)
        assertEquals(first+listOf(ScaniaS6.openingForAddress("1E"),"*608_1A_80","*607")+first+
            listOf(reserve)+List(4){"*608_1A_80"}+listOf("*203","*203","*608_17_FF_FF","*607","*203"),f.sent)
        val archive=requireNotNull(MiniFamilyHistory.scania(f.log.toString()))
        assertTrue(archive.fullyReplayed)
        assertEquals(channel,archive.blocks.single().originAt(0)?.channel)
        assertFalse(MiniFamilyHistory.scania(f.log.toString().replace("2 EVENT S6_VIS_RESERVE_1C\n",""))?.fullyReplayed==true)
        val old=Fake(identity="*255")
        MiniScaniaRead.replay("1E",ScaniaS6.Pass.TRUCK,old::reply,{old.log.append("2 EVENT "+it+"\n")},false)
        old.log.append("3 END SPP_NO_ECU_DATA | SELECTED Выбор машины\n")
        assertFalse(reserve in old.sent)
        assertTrue(requireNotNull(MiniFamilyHistory.scania(old.log.toString())).fullyReplayed)
    }

    @Test fun visNeverReopensOnRefusalLostCloseOrOtherAddress(){
        for(f in listOf(Fake(identity="*255",close="*!"),Fake(identity="*255",badIdle=true),
                Fake(identity="*127 26 17"),Fake(list="*255"),Fake(opened="*!"))){
            f.run(ScaniaS6.Pass.TRUCK,"1E")
            assertFalse(ScaniaS6.VIS_RESERVE in f.sent)
        }
        val unrelated=Fake(identity="*255")
        unrelated.run(ScaniaS6.Pass.TRUCK,"03")
        assertFalse(ScaniaS6.VIS_RESERVE in unrelated.sent)
        val direct=Fake(identity="*255")
        direct.run(ScaniaS6.Pass.DIRECT,"1E")
        assertFalse(ScaniaS6.VIS_RESERVE in direct.sent)
        val lost=Fake(identity="*255")
        assertFalse(lost.run(ScaniaS6.Pass.TRUCK,"1E").blocks.single().complete)
        assertEquals(1,lost.sent.count{it==ScaniaS6.VIS_RESERVE})
        assertFalse("*608_17_FF_FF" in lost.sent)
    }

    @Test fun noAutomaticRetryNoFalseEmptyAndClosedRequired() {
        val standard=Fake(identity="*255")
        standard.run(ScaniaS6.Pass.TRUCK,"03")
        assertFalse("*608_17_FF_FF" in standard.sent)
        for(fake in listOf(Fake(status="*0 2400"),Fake(opened="*!"))){
            assertFalse(fake.run(ScaniaS6.Pass.DIRECT,"03").blocks.single().complete)
            assertFalse("*608_17_FF_FF" in fake.sent)
        }
        for(reply in listOf("*255","*87 1 10","*87 0 0","*127 23 17")){
            val r=Fake(list=reply).run(ScaniaS6.Pass.DIRECT,"10")
            assertFalse(r.blocks.single().complete)
            if(reply=="*255")assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,r.outcome)
        }
        val broken=Fake(list="*87 1 16 10 231 1 32 9 10 12 88 41",close="*!").run(ScaniaS6.Pass.DIRECT,"00")
        assertFalse(broken.blocks.single().complete)
        assertTrue(broken.blocks.single().codes.single().contains("4106"))
        assertFalse(Fake(close="*!").run(ScaniaS6.Pass.DIRECT,"00").blocks.single().complete)
        assertTrue(Fake().run(ScaniaS6.Pass.DIRECT,"00").blocks.single().complete)
    }

    @Test fun cableAppliesOnlyToRoundConnectorModels(){
        fun note(m:String,y:Int)=miniChannelSummary(TruckCandidate("Scania",listOf(m)),m,y)
        assertTrue(note("R-114",2001).contains("W074062662"))
        assertTrue(note("4 series",2001).contains("W074062662"))
        assertTrue(note("114",2001).contains("W074062662"))
        assertFalse(note("G",2011).contains("W074062662"))
    }
}
