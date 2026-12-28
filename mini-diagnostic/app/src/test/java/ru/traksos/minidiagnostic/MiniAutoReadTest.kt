package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Test

class MiniAutoReadTest {
    private val first=CdpJ1939Route.entries.first()
    private val second=CdpJ1939Route.entries.last()
    private val actros=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013)
    @Test fun everyMakeAndModelUsesOnlyVerifiedTransport(){
        var count=0
        for(make in TruckCatalog.candidates)for(model in make.families){
            val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,make,model,2020,null)!!
            assertTrue(MiniAutoRead.resolve(vehicle,null,emptyList(),second) is MiniAutoRead.Blocked)
            val required=if(vehicle.make=="Shacman" && model=="X5000"){
                assertTrue(MiniAutoRead.resolve(vehicle,null,listOf(CdpJ1939Route.CAN_6_14_250),second) is MiniAutoRead.Blocked)
                CdpJ1939Route.CAN_6_14_500
            } else first
            val bound=MiniAutoRead.resolve(vehicle,null,listOf(required),second) as MiniAutoRead.Network
            assertEquals(listOf(required),bound.routes.toList())
            assertTrue(MiniAutoRead.resolve(vehicle,AddressedFaultProfile.MR,listOf(first)) is MiniAutoRead.Blocked)
            count++
        }
        assertTrue(count>100)
    }
    @Test fun exactOnlyAndNeverLinkOnly(){
        val plan=MiniAutoRead.resolve(actros,null,listOf(first)) as MiniAutoRead.Direct
        assertEquals(7,plan.profiles.size)
        assertTrue(plan.profiles.all{it.canReadList})
        assertTrue(MiniAutoRead.resolve(actros,AddressedFaultProfile.FM,listOf(first)) is MiniAutoRead.Blocked)
        val one=MiniAutoRead.resolve(actros,AddressedFaultProfile.BS,emptyList()) as MiniAutoRead.Direct
        assertEquals(listOf(AddressedFaultProfile.BS),one.profiles)
    }
    @Test fun preferCompleteUniqueCurrentRouteOnly(){
        val state=MiniScanState()
        state.routes=listOf(first,second)
        val block=MiniScanBlock(second.name+"/0","Двигатель",emptyList(),true)
        val ok=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"",blocks=listOf(block))
        state.accept(ok,null)
        assertEquals(second,state.preferred)
        val truck=TruckCatalog.candidates.first{it.maker=="MAN"}
        val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,truck,"TGX",2020,null)!!
        val next=MiniAutoRead.resolve(vehicle,null,state.routes,state.preferred) as MiniAutoRead.Network
        assertEquals(listOf(second,first),next.routes.toList())
        for(bad in listOf(ok.copy(journalIssue=true),ok.copy(transportIssue=true),
            ok.copy(blocks=listOf(block.copy(complete=false))),
            ok.copy(blocks=listOf(block,block.copy(id=first.name+"/3"))))){
            state.accept(ok,null)
            state.accept(bad,null)
            assertNull(state.preferred)
        }
    }
    @Test fun blockedPlansDoNotCheckBluetoothOrFallbackToNetwork(){
        val man=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("MAN",listOf("TGX")),"TGX",2018,null)!!
        val missing=MiniAutoRead.resolve(man,null,emptyList())
        assertEquals("NO_EXACT_BINDING",missing.preflight { error("must not inspect Bluetooth") })
        val brakes=man.forSystem(TruckSystem.BRAKES)
        val stale=MiniAutoRead.resolve(brakes,AddressedFaultProfile.BS,listOf(first))
        assertEquals("NO_EXACT_BLOCK",stale.preflight { error("no network fallback") })
        val network=MiniAutoRead.resolve(man,null,listOf(first))
        val exact=MiniAutoRead.resolve(actros,AddressedFaultProfile.BS,emptyList())
        val link=MiniAutoRead.resolve(actros,AddressedFaultProfile.FM,emptyList(),checkOnly=true)
        for(plan in listOf(network,exact,link)){
            assertEquals("ADAPTER_NOT_READY",plan.preflight { false })
            assertNull(plan.preflight { true })
        }
    }

    @Test fun rejectedBlockKeepsSystemAndEcuWithoutTraffic(){
        val dir=Files.createTempDirectory("blocked-ecu").toFile()
        try{
            val journal=AutocomLocalJournal(dir)
            val vehicle=actros.forSystem(TruckSystem.BRAKES)
            assertTrue(journal.autoReadBlocked(vehicle,"ADAPTER_NOT_READY","BS",101L){11L})
            val out=ByteArrayOutputStream()
            journal.exportTo(out)
            val log=out.toString("UTF-8")
            assertTrue(log.contains("END NOT_ATTEMPTED ADAPTER_NOT_READY"))
            assertTrue(log.contains("Mercedes-Benz / Actros MP3 / 2013 / BS SYSTEM=BRAKES"))
            assertFalse(log.contains("TX_ATTEMPT"))
        }finally{dir.deleteRecursively()}
    }

    @Test fun recordsUnsentWithoutInterruptingHeldSocket(){
        val dir=Files.createTempDirectory("auto-read").toFile()
        try{
            val journal=AutocomLocalJournal(dir)
            val held=journal.begin("link",100L){10L}
            assertTrue(journal.autoReadBlocked(actros,"ADAPTER_NOT_READY","MR",101L){11L})
            held.event("STILL_OPEN")
            assertTrue(journal.end(held,"SPP_CONNECTED"))
            val out=ByteArrayOutputStream()
            journal.exportTo(out)
            val text=out.toString("UTF-8")
            assertTrue(text.contains("END NOT_ATTEMPTED ADAPTER_NOT_READY"))
            assertTrue(text.contains("Mercedes-Benz / Actros MP3 / 2013 / MR"))
            assertTrue(text.contains("EVENT STILL_OPEN"))
            assertFalse(text.contains("TX_ATTEMPT"))
            assertEquals(2,journal.count())
        }finally{dir.deleteRecursively()}
    }

    @Test fun exactVehicleListsBlocksBeforeFirstScanAndPreservesSystem(){
        val choices=actros.blockChoices()
        assertEquals(7,choices.count{it.profile?.canReadList==true})
        assertEquals(2,choices.count{it.profile?.canReadList==false})
        for(choice in choices){
            val target=choice.exactFor(actros) ?: continue
            val scoped=actros.forSystem(choice.system)
            val plan=MiniAutoRead.resolve(scoped,target,listOf(first),checkOnly=!target.canReadList)
            if(target.canReadList)assertEquals(MiniAutoRead.Direct(listOf(target)),plan)
            else assertEquals(MiniAutoRead.Link(target),plan)
            val events=scoped.journalEvents(target,!target.canReadList)
            assertTrue("SEL_SYSTEM_"+choice.system.name in events)
            assertTrue("SEL_ECU_"+target.name in events)
            assertFalse("SEL_MODE_J1939_NETWORK" in events)
        }
        assertTrue(MiniAutoRead.resolve(actros,null,listOf(first),checkOnly=true) is MiniAutoRead.Blocked)
        assertTrue(MiniAutoRead.resolve(actros,AddressedFaultProfile.MR,listOf(first),checkOnly=true) is MiniAutoRead.Blocked)
    }

    @Test fun changingTruckOrYearRejectsStaleBlockEvenWithNetworkConfigured(){
        val engine=actros.blockChoices().single{it.profile==AddressedFaultProfile.MR}
        for((make,model,year) in listOf(Triple("Mercedes-Benz","Actros MP3",2008),
            Triple("Scania","R",2018),Triple("MAN","TGX",2018),Triple("Volvo","FH4",2018))){
            val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)!!
            assertNull(engine.exactFor(vehicle))
            assertTrue(vehicle.blockChoices().all{it.profile==null})
            val requested=vehicle.forSystem(TruckSystem.ENGINE)
            assertTrue(MiniAutoRead.resolve(requested,null,listOf(first)) is MiniAutoRead.Blocked)
            assertTrue(MiniAutoRead.resolve(requested,engine.profile,listOf(first)) is MiniAutoRead.Blocked)
            assertTrue(MiniAutoRead.resolve(requested,AddressedFaultProfile.FM,listOf(first),checkOnly=true) is MiniAutoRead.Blocked)
            assertTrue(MiniAutoRead.resolve(vehicle,null,listOf(first)) is MiniAutoRead.Network)
        }
    }

    @Test fun failedRetryKeepsPriorCodesAndDoesNotAuthorizeParameters(){
        val scan=MiniScanState()
        val line=CdpJ1939Route.CAN_6_14_250
        val old=MiniScanBlock(line.name+"/0","Двигатель",listOf("SPN 110 FMI 3"),true,networkSystem=TruckSystem.ENGINE,activeResult="1")
        scan.rows=listOf(old);scan.routes=listOf(line);scan.focus=old.id
        scan.begin(null,true)
        scan.accept(MiniBenchResult(MiniBenchOutcome.FAILED,"power lost",transportIssue=true),null)
        assertEquals(listOf(old),scan.rows)
        assertTrue(scan.showingPrevious)
        assertNull(scan.parameterOrigin(TruckSystem.ENGINE,line))
        scan.begin(null,true)
        val new=old.copy(codes=listOf("SPN 190 FMI 2"))
        scan.accept(MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"ok",blocks=listOf(new)),null)
        assertEquals(listOf(new),scan.rows)
        assertFalse(scan.showingPrevious)
    }

    @Test fun onlyRespondingSystemsAndStableNumbers(){
        val a=MiniScanBlock("busB/11","Тормоза",emptyList(),true,networkSystem=TruckSystem.BRAKES)
        val b=a.copy(id="busA/11",codes=listOf("42"))
        val absent=a.copy(id="busA/0",responded=false,complete=false,networkSystem=TruckSystem.ENGINE)
        val unknown=a.copy(id="busA/200",title="Блок №200",networkSystem=TruckSystem.UNKNOWN)
        val rows=listOf(a,b,absent,unknown)
        assertEquals(listOf(TruckSystem.BRAKES),rows.availableSystems())
        assertEquals("Тормоза · №2",a.displayTitle(rows))
        assertEquals("Тормоза · №1",b.displayTitle(rows.reversed()))
        assertEquals(a.title,a.displayTitle(listOf(a,absent)))
        assertTrue(listOf(unknown,absent).availableSystems().isEmpty())
    }

    @Test fun networkInterestDoesNotSelectAnEcuOrEnableRoutes(){
        for((make,model) in listOf("MAN" to "TGX","Scania" to "R","Volvo" to "FH4")){
            val v=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,2020,null)!!
            val events=v.networkEvents(TruckSystem.BRAKES)
            assertTrue("NETWORK_INTEREST_BRAKES" in events)
            assertTrue("SEL_MODE_J1939_NETWORK" in events)
            assertTrue("SEL_SYSTEM_NETWORK" in events)
            assertFalse(events.any{it.startsWith("SEL_ECU_")})
            assertEquals(v.journalEvents(),v.networkEvents(TruckSystem.UNKNOWN))
            assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
            assertNull(v.forSystem(TruckSystem.ENGINE).networkInterest(TruckSystem.BRAKES))
        }
        assertNull(actros.networkInterest(TruckSystem.ENGINE))
    }

    @Test fun networkPriorityKeepsBothLinesAndDistinguishesMissingFromClean(){
        val engine=MiniScanBlock(first.name+"/0","Engine",listOf("a","b"),true,networkSystem=TruckSystem.ENGINE)
        val brakes=MiniScanBlock(first.name+"/11","Brakes",emptyList(),true,networkSystem=TruckSystem.BRAKES)
        val partial=brakes.copy(id=second.name+"/11",complete=false,responded=true,codes=listOf("c"))
        val silent=brakes.copy(id="silent",complete=false,responded=false)
        val rows=listOf(engine,brakes,partial,silent)
        val events=listOf("NETWORK_INTEREST_BRAKES")
        assertEquals(listOf(partial,brakes,engine),rows.orderedAnswers(TruckSystem.BRAKES))
        assertEquals(listOf(engine,partial,brakes),rows.orderedAnswers(null))
        assertEquals("NETWORK_ROLE_MATCHES_2",rows.networkInterestResult(events))
        assertEquals("NETWORK_ROLE_MATCHES_0",listOf(engine,silent).networkInterestResult(events))
        assertNull(rows.networkInterestResult(emptyList()))
        assertNull(rows.networkInterestResult(events+events))
        assertNull(rows.networkInterestResult(listOf("NETWORK_INTEREST_UNKNOWN")))
    }
}
