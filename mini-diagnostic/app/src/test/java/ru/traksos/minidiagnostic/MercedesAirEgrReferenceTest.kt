package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesAirEgrReferenceTest {
    @Test fun sourceScopeDoesNotAssumeHardware(){
        val r=MercedesAirEgrReference
        assertTrue(r.scope(963,"471.9",setOf("M5Z")).speedSensor2012)
        assertFalse(r.scope(963,"471.9",emptySet()).speedSensor2012)
        assertFalse(r.scope(964,"471.9",setOf("M5Z")).turbo2012)
        assertTrue(r.scope(964,"471.9",emptySet()).egr2012)
        assertFalse(r.scope(963,"473.9",setOf("M5Z")).egr2012)
        assertTrue(r.scope(963,"473.9",emptySet()).mcm2019)
        assertFalse(r.scope(930,"471.9",setOf("M5Z")).mcm2019)
    }
    @Test fun exactExistingKeysAndRepairDispatch(){
        val r=MercedesAirEgrReference
        val groups=listOf(r.airCodes,r.turboCodes,r.egrCodes,r.compoundCodes)
        assertEquals(listOf(36,8,32,3),groups.map{it.size})
        assertEquals(79,groups.flatten().toSet().size)
        val f=BulletinFamily.MB_MP4_MCM
        for(code in groups.flatten()){
            assertNotNull(TruckBulletinCatalog.lookup(f,code))
            assertNotNull(MiniFullRepairCatalog.bulletin(f,code))
        }
        assertTrue(MiniFullRepairCatalog.bulletin(f,"670002")!!.checks.any{it.contains("индуктивный")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"810203")!!.measurements.any{it.contains("2,8 бар")&&it.contains("не давление наддува")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"91020A")!!.checks.any{it.contains("бесщёточный")&&it.contains("CAN")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"901210")!!.measurements.any{it.contains("не критерий")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"9B0103")!!.checks.any{it.contains("Не путать с датчиком перепада DPF")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"10F0E3")!!.checks.any{it.contains("не подтверждён")})
    }
}
