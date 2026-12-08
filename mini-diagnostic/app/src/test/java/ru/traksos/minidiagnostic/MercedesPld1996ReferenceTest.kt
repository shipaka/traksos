package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesPld1996ReferenceTest {
    @Test fun exactCodeAndPage(){
        val f=BulletinFamily.MB_PLD_SKN_1996
        val rows=MercedesPld1996Reference.entries
        assertEquals(115,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.code}.size)
        assertEquals("manufacturer_display_code",TruckReferenceExport.bulletinFormat(f))
        rows.forEach{assertNotNull(MiniFullRepairCatalog.bulletin(f,it.code))}
        assertNotNull(TruckBulletinCatalog.lookup(f,"0 10 15"))
        assertNull(TruckBulletinCatalog.lookup(f,"1015"))
        assertNull(TruckBulletinCatalog.lookup(f,"1 03 14"))
        assertEquals("Датчик распредвала: переполюсовка",TruckBulletinCatalog.lookup(f,"1 04 12")!!.description)
        assertTrue(MiniFullRepairCatalog.bulletin(f,"0 97 45")!!.measurements.any{it.contains("75%")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"1 40 41")!!.wiring!!.contains("55/12"))
        assertTrue(MiniFullRepairCatalog.bulletin(f,"2 99 65")!!.checks.any{it.contains("Не обходить")})
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","SK").contains("bulletin:"+f.name))
    }
    @Test fun fuelEngineSerialBoundary(){
        val p=MercedesPldFuelReference
        assertEquals(6.0,p.pressure("904.904",2604)!!.idleBar,0.0)
        assertEquals(4.3,p.pressure("904.904",2605)!!.idleBar,0.0)
        assertNull(p.pressure("904.904",null))
        assertNull(p.pressure("541.920",1234))
        assertNull(p.pressure("904.999",1234))
        assertEquals(4.3,p.pressure("906.910",null)!!.idleBar,0.0)
        assertEquals(1.4,p.returnFlow("904.908",27210)!!.idleMax,0.0)
        assertEquals(1.7,p.returnFlow("904.908",27211)!!.idleMax,0.0)
        assertEquals(4.0,p.returnFlow("904.905",27673)!!.governedMax,0.0)
        assertEquals(7.5,p.returnFlow("904.905",27674)!!.governedMax,0.0)
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"3015")!!.measurements.any{it.contains("002604")})
    }
}
