package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesLubricationReferenceTest {
    @Test fun sourceSpecificOilPressure(){
        val r=MercedesLubricationReference
        val p=r.pressureSpec(963,"470.9")!!
        assertEquals(80,p.oilTempMinC)
        assertEquals(100,p.oilTempMaxC)
        assertEquals(listOf(500,1100,1800),p.points.map{it.rpm})
        assertEquals(listOf(0.6,1.8,2.8),p.points.map{it.minimumBar})
        assertEquals(listOf(0.6,1.8,3.3),r.pressureSpec(964,"471.9")!!.points.map{it.minimumBar})
        assertEquals(3.3,r.pressureSpec(963,"473.9")!!.points.last().minimumBar,0.0)
        assertNull(r.pressureSpec(963,"936.9"))
        assertNull(r.pressureSpec(930,"471.9"))
        assertTrue(r.pressureDocument(964,"936.9")!!.contains("нормы не проверены"))
    }
    @Test fun exactExistingKeysAndRepairDispatch(){
        val r=MercedesLubricationReference
        val groups=listOf(r.pressureCodes,r.levelCodes,r.temperatureCodes)
        assertEquals(listOf(6,10,3),groups.map{it.size})
        assertEquals(19,groups.flatten().toSet().size)
        val f=BulletinFamily.MB_MP4_MCM
        for(code in groups.flatten()){
            assertNotNull(TruckBulletinCatalog.lookup(f,code))
            assertNotNull(MiniFullRepairCatalog.bulletin(f,code))
        }
        assertTrue(MiniFullRepairCatalog.bulletin(f,"640001")!!.checks.any{it.contains("Не прогревать")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"640003")!!.checks.any{it.contains("5 В")&&it.contains("B604")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"620005")!!.checks.any{it.contains("6 секунд")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"62000D")!!.checks.any{it.contains("параметризацию")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"AF001F")!!.measurements.any{it.contains("115 °C")&&it.contains("не универсальный")})
    }
}
