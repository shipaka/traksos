package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class EndurantXdValveRepairTest {
    private val xd=TruckVendorFamily.EATON_ENDURANT_XD
    private fun get(s:Int,f:Int)=MiniRepairCatalog.truck(xd,s,f)!!
    @Test fun coverageAndSeparation(){
        val rows=EndurantXdReference.entries.filter{EndurantXdValveRepair.lookup(it)!=null}
        assertEquals(195,rows.size)
        assertEquals(195,rows.map{it.spn to it.fmi}.distinct().size)
        for(r in rows)assertTrue(get(r.spn,r.fmi).scope.contains("Текст отдельной главы"))
        assertNull(EndurantXdValveRepair.lookup(TruckVendorDtcCatalog.lookup(TruckVendorFamily.EATON_ENDURANT_HD,5614,5,null)!!))
        assertNull(MiniRepairCatalog.truck(xd,5908,7))
    }
    @Test fun adapterPointsAndMechanicalConditions(){
        assertTrue(get(5614,5).measurements.last().contains("18–67"))
        assertTrue(get(5900,5).measurements.last().contains("3–48"))
        assertTrue(get(5901,5).measurements.last().contains("38–39"))
        assertTrue(get(768,5).measurements.last().contains("62–63"))
        assertTrue(get(5901,5).measurements.last().contains("3,4–5,5"))
        assertFalse(get(5908,5).measurements.any{it.contains("Ом")})
        assertTrue(get(5903,7).checks.any{it.contains("задний ход")})
        assertTrue(get(5903,31).checks.any{it.contains("первой ступени")})
        assertTrue(get(5614,18).checks.any{it.contains("перегрев")})
    }
}
