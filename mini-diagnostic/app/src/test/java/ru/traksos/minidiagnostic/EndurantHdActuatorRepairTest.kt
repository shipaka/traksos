package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class EndurantHdActuatorRepairTest {
    private val hd=TruckVendorFamily.EATON_ENDURANT_HD
    private fun get(s:Int,f:Int)=MiniRepairCatalog.truck(hd,s,f)!!
    @Test fun exactExistingMembershipAndConflict(){
        val rows=EndurantHdReference.entries.filter(EndurantHdActuatorRepair::confirmed)
        assertEquals(290,rows.size)
        assertEquals(rows.size,rows.map{it.spn to it.fmi}.distinct().size)
        for(r in rows){
            val card=get(r.spn,r.fmi)
            assertFalse(card.scope.contains("КОНФЛИКТ"))
            assertTrue(card.materials.single().url.contains("TRTS0950"))
            assertFalse(card.originalPageReviewed)
        }
        for(f in listOf(11,17,18,31)){
            val card=get(160,f)
            assertTrue(card.scope.contains("КОНФЛИКТ"))
            assertTrue(card.measurements.isEmpty())
            assertNull(card.wiring)
        }
        assertNull(MiniRepairCatalog.truck(hd,161,31))
        assertNull(EndurantHdActuatorRepair.lookup(TruckVendorDtcCatalog.lookup(TruckVendorFamily.EATON_ENDURANT_XD,161,6,null)!!))
    }
    @Test fun measurementsAreSpecificToShaftAndFmi(){
        assertTrue(get(161,6).measurements.first().contains("54–55"))
        assertTrue(get(160,6).measurements.first().contains("32–42"))
        assertTrue(get(191,6).measurements.first().contains("52–64"))
        assertTrue(get(191,6).measurements.last().contains("2–3"))
        assertTrue(get(161,14).measurements.isEmpty())
        assertTrue(get(5614,5).measurements.isEmpty())
        assertTrue(get(768,5).checks.any{it.contains("противоречат")})
        assertNull(get(5939,0).wiring)
    }
    @Test fun mechanicalAndElectricalAreSeparate(){
        assertNotEquals(get(5901,5).checks,get(5901,7).checks)
        assertNotEquals(get(5952,7).checks,get(5952,31).checks)
        assertNotEquals(get(5614,5).location,get(5616,5).location)
        assertEquals(get(161,6),MiniFullRepairCatalog.truck(hd,161,6))
    }
}
