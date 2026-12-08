package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class EatonLegacyRepairTest {
    private val ultra=TruckVendorFamily.EATON_ULTRASHIFT_PLUS
    private val fuller=TruckVendorFamily.EATON_FULLER_ADVANTAGE
    private fun get(f:TruckVendorFamily,s:Int,m:Int)=MiniRepairCatalog.truck(f,s,m)!!
    @Test fun exactFamiliesAndCoverage(){
        for((family,count) in listOf(ultra to 136,fuller to 122)){
            val rows=TruckVendorDtcCatalog.entries.filter{it.family==family}
            assertEquals(count,rows.size)
            assertEquals(count,rows.map{it.spn to it.fmi}.distinct().size)
            assertEquals(19,rows.count{get(family,it.spn,it.fmi).scope.contains("Текст отдельной главы")})
            for(r in rows)assertEquals(get(family,r.spn,r.fmi),MiniFullRepairCatalog.truck(family,r.spn,r.fmi))
        }
        assertNull(MiniRepairCatalog.truck(fuller,770,7))
        assertNotNull(MiniRepairCatalog.truck(ultra,770,7))
        assertNull(MiniRepairCatalog.truck(ultra,168,0))
        assertNull(MiniRepairCatalog.truck(ultra,168,4,1))
    }
    @Test fun conditionalMeasurementsAndSources(){
        for(f in listOf(ultra,fuller)){
            assertTrue(get(f,168,4).measurements.single().contains("7 В"))
            assertTrue(get(f,168,14).measurements.single().contains("10 с"))
            assertTrue(get(f,627,5).measurements.single().contains("0,4 Ом"))
            assertTrue(get(f,161,5).measurements.first().contains("7–8"))
            assertTrue(get(f,160,5).measurements.first().contains("15–16"))
            assertTrue(get(f,191,5).measurements.single().contains("4,5–6,0"))
            assertTrue(get(f,520271,3).materials.any{it.url.endsWith("FC66Gen2")})
            assertTrue(get(f,751,8).measurements.isEmpty())
        }
        assertTrue(get(ultra,161,5).materials.all{it.url.contains("TRTS0940")})
        assertTrue(get(fuller,161,5).materials.all{it.url.contains("TRTS0980")})
        assertNull(EatonLegacyRepair.lookup(TruckVendorDtcCatalog.lookup(TruckVendorFamily.EATON_ENDURANT_HD,161,5,null)!!))
    }
}
