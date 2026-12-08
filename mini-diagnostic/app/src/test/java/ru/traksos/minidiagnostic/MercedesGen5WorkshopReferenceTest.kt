package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesGen5WorkshopReferenceTest {
    private val r=MercedesGen5WorkshopReference
    private val s=MercedesGen5WorkshopReference.Selection(963,"V2B","471.9","J6B","715.352",setOf("G5G","E3W","M7T","B3H"))
    @Test fun exactGenerationAndMake(){
        assertFalse(r.available("MAN",TruckSystem.UNKNOWN))
        assertTrue(r.cards(s.copy(generation="V2A"),TruckSystem.UNKNOWN).isEmpty())
        assertTrue(r.cards(s.copy(series=964),TruckSystem.UNKNOWN).isEmpty())
        assertTrue(r.cards(s,TruckSystem.UNKNOWN).isNotEmpty())
    }
    @Test fun enginesAndOptionsDoNotLeak(){
        val cards=r.cards(s,TruckSystem.UNKNOWN)
        assertTrue(cards.any{it.aliases=="A4-COOLANT"})
        assertFalse(cards.any{it.aliases=="A4-936-B613"})
        assertFalse(r.cards(s.copy(options=emptySet()),TruckSystem.UNKNOWN).any{it.aliases=="XMC-NET"||it.aliases=="A4-COOLANT"})
        val medium=r.cards(s.copy(engine="936.9",options=setOf("936.916")),TruckSystem.UNKNOWN)
        assertTrue(medium.any{it.aliases=="A4-936-B614"})
        assertFalse(medium.any{it.aliases=="A4-ADBLUE"})
    }
    @Test fun cockpitAndGearboxAreExact(){
        assertFalse(r.cards(s.copy(cockpit="J6A"),TruckSystem.UNKNOWN).any{it.aliases=="A151-NET"})
        assertFalse(r.cards(s.copy(gearbox="715.999"),TruckSystem.TRANSMISSION).any{it.aliases=="TCM-NET"})
        assertTrue(r.cards(s,TruckSystem.TRANSMISSION).any{it.aliases=="TCM-SELECT"})
    }
    @Test fun uniqueSourceCards(){
        assertEquals(32,r.entries.size)
        assertEquals(r.entries.size,r.entries.map{it.id}.distinct().size)
        assertTrue(r.entries.all{it.source.isNotBlank()&&it.checks.isNotBlank()})
    }
}
