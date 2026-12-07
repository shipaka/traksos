package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class EndurantXdSensorRepairTest {
    private val xd=TruckVendorFamily.EATON_ENDURANT_XD
    private fun get(s:Int,f:Int)=MiniRepairCatalog.truck(xd,s,f)!!
    @Test fun exactScopeAndCoverage(){
        val rows=EndurantXdReference.entries.filter{EndurantXdSensorRepair.lookup(it)!=null}
        assertEquals(156,rows.size)
        assertEquals(156,rows.map{it.spn to it.fmi}.distinct().size)
        for(r in rows)assertTrue(get(r.spn,r.fmi).scope.contains("Текст отдельной главы"))
        assertNull(EndurantXdSensorRepair.lookup(TruckVendorDtcCatalog.lookup(TruckVendorFamily.EATON_ENDURANT_HD,161,6,null)!!))
        assertNull(MiniRepairCatalog.truck(xd,160,31))
    }
    @Test fun oilAndSpeedTestPointsRemainSeparate(){
        assertTrue(get(127,6).wiring!!.contains("20-way"))
        assertTrue(get(127,6).measurements.first().contains("3–9 кОм"))
        assertTrue(get(177,6).wiring!!.contains("74-way"))
        assertTrue(get(177,6).measurements.first().contains("33–43"))
        assertTrue(get(177,16).measurements.single().contains("30 мин"))
        assertTrue(get(161,6).measurements.single().contains("54–55"))
        assertTrue(get(160,6).measurements.single().contains("32–42"))
        assertTrue(get(191,6).measurements.single().contains("52–64"))
        assertTrue(get(161,3).measurements.isEmpty())
    }
    @Test fun railMechanicsAndClutchConditions(){
        assertTrue(get(5941,1).checks.any{it.contains("задний ход")})
        assertTrue(get(5942,0).checks.any{it.contains("верхний диапазон")})
        assertTrue(get(33,31).checks.any{it.contains("стояночного")})
        assertTrue(get(583,21).measurements.single().contains("−25%"))
        assertNull(get(583,13).wiring)
        assertFalse(get(127,6).originalPageReviewed)
    }
}
