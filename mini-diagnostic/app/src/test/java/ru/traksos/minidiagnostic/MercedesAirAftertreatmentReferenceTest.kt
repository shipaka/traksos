package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesAirAftertreatmentReferenceTest{
    private val r=MercedesAirAftertreatmentReference
    private val old=MercedesAirAftertreatmentReference.Selection(963,"471.9","M5Z",false,false)
    private fun ids(s:MercedesAirAftertreatmentReference.Selection)=r.cards(s,TruckSystem.UNKNOWN).map{it.aliases}.toSet()
    @Test fun turboAndEgrArchitecture(){
        assertTrue("turbo-radial06" in ids(old))
        assertFalse("turbo-radial05" in ids(old))
        assertTrue("turbo-radial05" in ids(old.copy(emission="M5Y")))
        assertTrue("egr-b621" in ids(old))
        val next=ids(old.copy(gen2=true))
        assertTrue("egr-m5b" in next)
        assertFalse("egr-b621" in next)
        assertFalse("turbo-axial" in next)
        assertFalse("egr-b621" in ids(old.copy(gen2=null)))
    }
    @Test fun emissionAndVehicleScope(){
        assertTrue("dpf-b37" in ids(old))
        assertFalse("nox-in-eu5" in ids(old))
        val v=old.copy(emission="M5Y")
        assertTrue("nox-in-eu5" in ids(v))
        assertFalse("dpf-b37" in ids(v))
        assertFalse("nox-in-eu5" in ids(v.copy(vertical=true)))
        assertFalse("nox-in-eu5" in ids(v.copy(vertical=null)))
        assertFalse("nox-in-eu5" in ids(v.copy(series=964)))
        assertTrue(ids(old.copy(series=930)).isEmpty())
    }
    @Test fun historicalSoftwareAndComponentScope(){
        assertFalse("si-press" in ids(old))
        assertTrue("si-press" in ids(old.copy(historical2016=true)))
        assertFalse("si-press" in ids(old.copy(emission="M5Y",historical2016=true)))
        assertFalse("dpf-b37" in ids(old.copy(engine="936.9")))
        assertTrue("dpf-y628" in ids(old.copy(engine="473.9")))
        assertFalse("dpf-y628" in ids(old.copy(engine="936.9")))
    }
    @Test fun exactSourceIdsAndMake(){
        assertEquals(30,r.entries.size)
        assertEquals(30,r.entries.map{it.id}.distinct().size)
        assertTrue(r.entries.all{it.doc.isNotBlank()})
        assertFalse(r.available("MAN",TruckSystem.UNKNOWN))
        assertFalse(r.available("Mercedes-Benz",TruckSystem.BRAKES))
    }
}
