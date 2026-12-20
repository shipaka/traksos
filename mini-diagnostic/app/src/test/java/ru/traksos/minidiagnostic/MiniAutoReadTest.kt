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
            val bound=MiniAutoRead.resolve(vehicle,null,listOf(first),second) as MiniAutoRead.Network
            assertEquals(listOf(first),bound.routes.toList())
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
}
