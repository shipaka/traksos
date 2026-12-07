package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesTimingReferenceTest {
    @Test fun timingPatternHasExactSourceScope(){
        val r=MercedesTimingReference
        val p=r.pattern(963,"471.9")!!
        assertEquals(6,p.crankPitchDeg)
        assertEquals(18,p.crankGapDeg)
        assertEquals(12,p.camRegularGrooves)
        assertEquals(30,p.camPitchDeg)
        assertTrue(p.extraCamGroove)
        assertNotNull(r.pattern(964,"473.9"))
        assertNull(r.pattern(963,"936.9"))
        assertNull(r.pattern(930,"471.9"))
    }
    @Test fun brakeGroupsRequireExactOption(){
        val r=MercedesTimingReference
        assertEquals(mapOf("Y624" to "1–3","Y625" to "4–6"),r.brakeValveGroups(963,"470.9",setOf("M5U")))
        assertNotNull(r.brakeValveGroups(964,"473.9",setOf("M5V")))
        assertNull(r.brakeValveGroups(963,"471.9",emptySet()))
        assertNull(r.brakeValveGroups(963,"471.9",setOf("M5U","M5V")))
        assertNull(r.brakeValveGroups(963,"936.9",setOf("M5V")))
    }
    @Test fun exactExistingKeysAndRepairDispatch(){
        val r=MercedesTimingReference
        val groups=listOf(r.crankCodes,r.camCodes,r.actuatorCodes,r.brakeCodes)
        assertEquals(listOf(7,4,5,15),groups.map{it.size})
        assertEquals(31,groups.flatten().toSet().size)
        val f=BulletinFamily.MB_MP4_MCM
        for(code in groups.flatten()){
            assertNotNull(TruckBulletinCatalog.lookup(f,code))
            assertNotNull(MiniFullRepairCatalog.bulletin(f,code))
        }
        assertTrue(MiniFullRepairCatalog.bulletin(f,"7C0202")!!.measurements.any{it.contains("18°")&&it.contains("не процент")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"D3020E")!!.checks.any{it.contains("не переставлять провода")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"1DF0E3")!!.measurements.any{it.contains("полный текст недоступен")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"300403")!!.checks.any{it.contains("1–3 и 4–6")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"580403")!!.checks.any{it.contains("Не переносить на него")})
    }
}
