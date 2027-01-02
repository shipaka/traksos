package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniIdentityReadEntryTest {
    private fun vehicle(make:String="Scania",model:String="G",year:Int=2011,system:TruckSystem=TruckSystem.ENGINE)=
        requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,system))
    private val selected=vehicle()
    private fun visible(current:MiniSelectedRead?=selected,recorded:MiniSelectedRead?=selected,
        alias:String=" truck ",recordedAlias:String="truck",liveVehicle:MiniSelectedRead?=selected,
        liveAlias:String="truck",mode:String="j1939pilot",profile:ExtraSnapshot?=ExtraSnapshot.IDENTITY,
        generic:Boolean=false,recordedSession:Long?=7L,liveSession:Long=7L)=
        MiniIdentityReadEntry.ownsResult(current,recorded,alias,recordedAlias,liveVehicle,liveAlias,
            mode,profile,generic,recordedSession,liveSession)

    @Test fun directEntriesKeepTheExistingDocumentaryRouteGate(){
        assertEquals(setOf(ExtraSnapshot.IDENTITY,ExtraSnapshot.CALIBRATION,ExtraSnapshot.READINESS),
            MiniIdentityReadEntry.entries.map{it.profile}.toSet())
        assertTrue(MiniIdentityReadEntry.available(selected))
        assertTrue(MiniIdentityReadEntry.available(vehicle("Volvo","FH",2011)))
        assertFalse(MiniIdentityReadEntry.available(vehicle("Volvo","FH4",2019)))
        assertFalse(MiniIdentityReadEntry.available(vehicle("Mercedes-Benz","Actros MP3",2013)))
        assertFalse(MiniIdentityReadEntry.available(null))
        val offer=requireNotNull(MiniSelectedSae.offer(selected))
        assertFalse(offer.allows(emptyList(),true,true))
        assertFalse(offer.allows(offer.routes,false,true))
        assertFalse(offer.allows(listOf(CdpJ1939Route.CAN_3_11_250),true,true))
        assertTrue(offer.allows(offer.routes,true,true))
        assertTrue(MiniReadModels.routes(selected).isEmpty())
        val identity=MiniIdentityReadEntry.IDENTITY
        assertEquals(60928,identity.profile.keys.last())
        assertTrue("NAME" in identity.purpose && "только связь" in identity.purpose)
    }

    @Test fun resultBelongsToTheExactVehicleSystemAliasAndLiveSession(){
        for(entry in MiniIdentityReadEntry.entries)assertTrue(visible(profile=entry.profile))
        assertFalse(visible(current=null))
        assertFalse(visible(current=vehicle(model="R")))
        assertFalse(visible(current=vehicle(year=2012)))
        assertFalse(visible(current=vehicle(system=TruckSystem.BRAKES)))
        assertFalse(visible(recorded=null))
        assertFalse(visible(recorded=vehicle(system=TruckSystem.BRAKES)))
        assertFalse(visible(alias="other truck"))
        assertFalse(visible(recordedAlias="other truck"))
        assertFalse(visible(liveVehicle=null))
        assertFalse(visible(liveVehicle=vehicle(year=2012)))
        assertFalse(visible(liveAlias="other truck"))
        assertFalse(visible(recordedSession=null))
        assertFalse(visible(recordedSession=0L,liveSession=0L))
        assertFalse(visible(recordedSession=6L))
        assertFalse(visible(liveSession=8L))
    }

    @Test fun unrelatedAndGenericOperationsCannotBecomeIdentityResults(){
        for(mode in listOf("identity","metadata","link","scaniaS6","mp3snapshot"))
            assertFalse(visible(mode=mode))
        for(profile in ExtraSnapshot.entries.filter{MiniIdentityReadEntry.forProfile(it)==null})
            assertFalse(visible(profile=profile))
        assertFalse(visible(profile=null))
        assertFalse(visible(generic=true))
    }

    @Test fun cancellationKeepsOwnedEvidenceButLateCompletionCannotReopenIt(){
        val running=MiniBenchState().select(MiniAdapterKind.AUTOCOM).begin()
        val cancelled=running.cancel()
        assertTrue(visible())
        assertEquals(MiniBenchPhase.FINISHED,cancelled.phase)
        assertEquals(cancelled,cancelled.complete(running.epoch,MiniAdapterKind.AUTOCOM,
            MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"late reply")))
        assertFalse(visible(liveSession=8L))
    }
}
