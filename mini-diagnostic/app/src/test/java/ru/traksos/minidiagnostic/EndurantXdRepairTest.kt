package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class EndurantXdRepairTest {
    private val xd=TruckVendorFamily.EATON_ENDURANT_XD
    private fun get(s:Int,f:Int)=MiniRepairCatalog.truck(xd,s,f)!!
    @Test fun allExactXdKeysHaveOwnCards(){
        val rows=EndurantXdReference.entries
        assertEquals(877,rows.size)
        assertEquals(rows.size,rows.map{it.spn to it.fmi}.distinct().size)
        for(r in rows){
            val card=get(r.spn,r.fmi)
            assertTrue(card.scope.contains("Endurant XD"))
            assertTrue(card.materials.any{it.url.contains("TRTS0960")})
            assertFalse(card.originalPageReviewed)
        }
        assertEquals(407,rows.count{get(it.spn,it.fmi).scope.contains("Текст отдельной главы")})
    }
    @Test fun distinctFcForSameSpnAndXdOnlyRails(){
        assertTrue(get(5052,0).materials.any{it.url.endsWith("FC345")})
        assertTrue(get(5052,7).materials.any{it.url.endsWith("FC949")})
        assertTrue(get(5052,14).measurements.single().contains("три"))
        assertTrue(get(4218,6).measurements.single().contains("4,75"))
        assertTrue(get(6144,18).location.contains("штока A"))
        assertNull(MiniRepairCatalog.truck(TruckVendorFamily.EATON_ENDURANT_HD,4218,6))
    }
    @Test fun noHdExtrapolationOrInventedFmi(){
        assertTrue(get(168,0).measurements.single().contains("5 с"))
        assertTrue(MiniRepairCatalog.truck(TruckVendorFamily.EATON_ENDURANT_HD,168,0)!!.measurements.single().contains("1 с"))
        assertNull(MiniRepairCatalog.truck(xd,160,31))
        for(f in listOf(14,20,21,31))assertNull(MiniRepairCatalog.truck(xd,37,f))
        assertTrue(get(37,2).checks.any{it.contains("5541100")})
        assertTrue(get(37,2).checks.any{it.contains("четыре сочетания")})
        assertTrue(get(21151,0).measurements.isEmpty())
        assertNull(MiniRepairCatalog.truck(xd,168,0,1))
        assertEquals(get(5052,7),MiniFullRepairCatalog.truck(xd,5052,7))
    }
}
