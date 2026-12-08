package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesCoolantReferenceTest {
    @Test fun sourceSpecificLimits(){
        val r=MercedesCoolantReference
        val s=r.leakSpec(963,"936.9")!!
        assertEquals(1.0,s.testBar,0.0)
        assertEquals(5,s.minMinutes)
        assertEquals(10,s.maxMinutes)
        assertEquals(0.0,s.allowedDropBar,0.0)
        assertNotNull(r.leakSpec(964,"473.9"))
        assertNull(r.leakSpec(967,"936.9"))
        assertNull(r.leakSpec(963,"460.9"))
        val t=r.thermostatRange(964,"936.9")!!
        assertEquals(83,t.startC)
        assertEquals(95,t.fullOpenC)
        assertNull(r.thermostatRange(963,"471.9"))
        assertTrue(r.b3hScope(963,setOf("B3H")))
        assertFalse(r.b3hScope(963,emptySet()))
        assertFalse(r.b3hScope(967,setOf("B3H")))
    }
    @Test fun exactExistingKeysAndRepairDispatch(){
        val r=MercedesCoolantReference
        val mcm=r.inletCodes+r.outletCodes+r.systemCodes
        val cpc=r.levelCodes+r.pressureCodes+r.valveCodes
        assertEquals(15,mcm.size)
        assertEquals(13,cpc.size)
        val m=BulletinFamily.MB_MP4_MCM
        val c=BulletinFamily.MB_WIS_CPC_2012
        for(code in mcm){
            assertNotNull(TruckBulletinCatalog.lookup(m,code))
            assertTrue(MiniFullRepairCatalog.bulletin(m,code)!!.measurements.any{it.contains("5–10 минут")})
        }
        for(code in cpc)assertNotNull(TruckBulletinCatalog.lookup(c,code))
        assertTrue(MiniFullRepairCatalog.bulletin(m,"611003")!!.checks.any{it.contains("высокой температурой")})
        assertTrue(MiniFullRepairCatalog.bulletin(m,"6E001F")!!.checks.any{it.contains("перепад температур")})
        assertTrue(MiniFullRepairCatalog.bulletin(c,"6F0005")!!.checks.any{it.contains("перемычкой")})
        assertTrue(MiniFullRepairCatalog.bulletin(c,"15F0E5")!!.measurements.any{it.contains("480–1480 мбар")})
        assertTrue(MiniFullRepairCatalog.bulletin(c,"12F0E3")!!.checks.any{it.contains("B3H")})
    }
}
