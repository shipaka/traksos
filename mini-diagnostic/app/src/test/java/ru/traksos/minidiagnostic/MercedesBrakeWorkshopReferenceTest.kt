package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesBrakeWorkshopReferenceTest{
    private val r=MercedesBrakeWorkshopReference
    private val w=MercedesBrakeWorkshopReference.Selection("963","Z1H","V2B",air="B1H",confirmed=true)
    private fun ids(s:MercedesBrakeWorkshopReference.Selection)=r.cards(s).map{it.aliases}.toSet()
    @Test fun vendorAndGenerationAreSeparate(){
        assertTrue("A20" in ids(w))
        assertFalse("A20a" in ids(w))
        assertTrue("CAN11" in ids(w))
        val k=ids(w.copy(supplier="Z1G",generation="V2A"))
        assertTrue("A20a" in k)
        assertFalse("A20" in k)
        assertFalse("CAN11" in k)
        assertTrue("mod-axle-comm" in k)
        assertFalse("A157" in k)
    }
    @Test fun eapuGenerationAndOption(){
        assertTrue("A18-b6" in ids(w))
        assertFalse("A18-b7" in ids(w))
        assertTrue("A18-b7" in ids(w.copy(air="B1I")))
        assertFalse("A18-b7" in ids(w.copy(generation="V2A",air="B1I")))
        assertFalse("A157" in ids(w.copy(series="964")))
    }
    @Test fun brakePressureTableScope(){
        assertFalse("table-10" in ids(w))
        assertTrue("table-10" in ids(w.copy(option="B1B")))
        val old=MercedesBrakeWorkshopReference.Selection("930",confirmed=true)
        assertEquals(9,r.cards(old).size)
        assertTrue("table-60" in ids(old))
        assertTrue(ids(old.copy(series="970")).isEmpty())
        assertEquals(9,ids(old.copy(series="970",option="BB8")).size)
        assertTrue(ids(old.copy(series="375")).isEmpty())
    }
    @Test fun allRequireConfirmationAndUniqueSources(){
        assertEquals(44,r.entries.size)
        assertEquals(44,r.entries.map{it.id}.distinct().size)
        assertTrue(r.cards(w.copy(confirmed=false)).isEmpty())
        assertFalse(r.available("MAN",TruckSystem.BRAKES))
        assertFalse(r.available("Mercedes-Benz",TruckSystem.ENGINE))
        assertTrue(r.cards(w).all{it.source.startsWith("https://")})
    }
}
