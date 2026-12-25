package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniHdReadGuideTest {
    private val line=CdpJ1939Route.entries.first()
    private fun truck(make:String,model:String,year:Int=2018)=
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)!!

    @Test fun realFieldChangesPriorityWithoutChangingAddress(){
        val engine=truck("Scania","R").forSystem(TruckSystem.ENGINE)
        val intake=MiniHdReadGuide.suggest(engine,setOf(91,92,999999)).first()
        assertEquals(ExtraSnapshot.INTAKE,intake.group)
        assertEquals(setOf(91,92),intake.matching)
        assertEquals(ExtraSnapshot.COMMON,MiniHdReadGuide.suggest(engine,setOf(190)).first().group)
        assertEquals(ExtraSnapshot.WHEELS,MiniHdReadGuide.suggest(
            truck("MAN","TGX").forSystem(TruckSystem.BRAKES),setOf(904)).first().group)
        assertEquals(ExtraSnapshot.GEAR,MiniHdReadGuide.suggest(
            truck("Volvo","FH4").forSystem(TruckSystem.TRANSMISSION),setOf(191)).first().group)
        assertTrue(MiniAutoRead.resolve(engine,null,listOf(line)) is MiniAutoRead.Blocked)
    }

    @Test fun networkRequestNeedsTheSameSelectionAndExplicitRoute(){
        val vehicle=truck("Scania","R")
        val request=MiniHdRequest(vehicle.forSystem(TruckSystem.ENGINE),ExtraSnapshot.COMMON,line)
        assertTrue(request.validFor(vehicle,listOf(line)))
        assertFalse(request.validFor(vehicle,emptyList()))
        assertFalse(request.validFor(truck("Scania","R",2019),listOf(line)))
        assertFalse(request.validFor(truck("Scania","S"),listOf(line)))
        assertFalse(request.validFor(truck("MAN","TGX"),listOf(line)))
        assertFalse(request.copy(group=ExtraSnapshot.SCANIA).validFor(vehicle,listOf(line)))
        assertFalse(request.copy(group=ExtraSnapshot.EXTENDED).validFor(vehicle,listOf(line)))
        val events=request.events()
        assertTrue("SEL_MODE_J1939_NETWORK" in events)
        assertTrue("SEL_SYSTEM_ENGINE" in events)
        assertTrue("HD_GROUP_COMMON" in events)
        assertFalse(events.any{it.startsWith("SEL_ECU_")})
    }

    @Test fun commonParametersAreOfferedOnRespondingNetworkWithoutBrandCatalog(){
        val vehicle=truck("Hyundai","HD78")
        val engine=vehicle.forSystem(TruckSystem.ENGINE)
        assertTrue(MiniHdReadGuide.suggest(engine).isEmpty())
        val suggestions=MiniHdReadGuide.forRespondingNetwork(engine,setOf(190))
        assertEquals(ExtraSnapshot.COMMON,suggestions.first().group)
        assertTrue(suggestions.none{it.group==ExtraSnapshot.SCANIA || it.group.sweep})
        assertTrue(MiniHdReadGuide.forRespondingNetwork(vehicle.forSystem(TruckSystem.UNKNOWN)).isEmpty())
        val request=MiniHdRequest(engine,ExtraSnapshot.COMMON,line)
        assertTrue(request.validFor(vehicle,listOf(line)))
        assertFalse(request.validFor(vehicle,emptyList()))
        assertFalse(request.validFor(truck("Hyundai","HD78",2019),listOf(line)))
        assertFalse(request.copy(group=ExtraSnapshot.SCANIA).validFor(vehicle,listOf(line)))
        val mp3=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013)
        assertFalse(MiniHdRequest(mp3.forSystem(TruckSystem.ENGINE),ExtraSnapshot.COMMON,line).validFor(mp3,listOf(line)))
    }

    @Test fun dataIsScopedToFiveMakesAndNeverChangesActros(){
        val rows=MINI_HD_ROWS.trim().lines().map{it.split('|')}
        assertEquals(setOf("MAN","Scania","Volvo","Renault Trucks","Mercedes-Benz"),rows.map{it[0]}.toSet())
        assertEquals(rows.size,rows.distinctBy{it.take(3)}.size)
        for(r in rows){
            assertEquals(4,r.size)
            TruckSystem.valueOf(r[1])
            assertTrue(r[2].toInt()>0 && r[3].split(',').all{it.toInt()>0})
        }
        assertTrue(MiniHdReadGuide.suggest(truck("Hyundai","HD78").forSystem(TruckSystem.ENGINE)).isEmpty())
        val mp3=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013)
        assertFalse(MiniHdRequest(mp3.forSystem(TruckSystem.ENGINE),ExtraSnapshot.COMMON,line).validFor(mp3,listOf(line)))
        assertEquals(7,(MiniAutoRead.resolve(mp3,null,emptyList()) as MiniAutoRead.Direct).profiles.size)
    }
}
