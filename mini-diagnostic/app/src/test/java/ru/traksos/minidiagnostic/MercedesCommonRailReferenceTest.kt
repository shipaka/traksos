package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesCommonRailReferenceTest {
    @Test fun exactSerialAndEngineSelection(){
        val r=MercedesCommonRailReference
        assertEquals("GF47.00-W-0002H",r.supplyDocument(963,"471.9",32690))
        assertEquals("GF47.00-W-0002HC",r.supplyDocument(964,"471.9",32691))
        assertEquals("GF47.00-W-0002HC",r.supplyDocument(963,"470.9",null))
        assertEquals("GF47.00-W-0002HC",r.supplyDocument(964,"473.9",null))
        assertNull(r.supplyDocument(963,"471.9",null))
        assertNull(r.supplyDocument(963,"471.9",-1))
        assertNull(r.supplyDocument(930,"471.9",32691))
        assertNull(r.supplyDocument(963,"936.9",null))
    }
    @Test fun exactDesignPressureScope(){
        val r=MercedesCommonRailReference
        val p=r.secondGeneration(963,"471.9",setOf("M5B"))!!
        assertEquals(1160,p.railMaxBar)
        assertEquals(2700,p.injectionMaxBar)
        assertNull(r.secondGeneration(963,"471.9",emptySet()))
        assertNull(r.secondGeneration(964,"471.9",setOf("M5B")))
        assertNull(r.secondGeneration(963,"470.9",setOf("M5B")))
    }
    @Test fun existingCodesHaveSpecificRepairCards(){
        val r=MercedesCommonRailReference
        val family=BulletinFamily.MB_MP4_MCM
        val groups=listOf(r.supplyCodes,r.railCodes,r.injectorCodes,r.dpfCodes)
        assertEquals(listOf(12,25,38,12),groups.map{it.size})
        assertEquals(87,groups.flatten().toSet().size)
        for(code in groups.flatten()){
            assertNotNull(TruckBulletinCatalog.lookup(family,code))
            assertTrue(MiniFullRepairCatalog.bulletin(family,code)!!.checks.any{it.contains("остаточного давления")})
        }
        assertTrue(MiniFullRepairCatalog.bulletin(family,"5E0001")!!.measurements.any{it.contains("0,1 бар")})
        assertTrue(MiniFullRepairCatalog.bulletin(family,"9D0004")!!.checks.any{it.contains("противоречивое")})
        assertTrue(MiniFullRepairCatalog.bulletin(family,"EE0A03")!!.checks.any{it.contains("4–6 / общая цепь")})
        assertTrue(MiniFullRepairCatalog.bulletin(family,"980D02")!!.checks.any{it.contains("не рампа и не насос AdBlue")})
        assertFalse(r.injectorCodes.contains("8E020A"))
    }
}
