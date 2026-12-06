package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesOlderSystemsReferenceTest {
    @Test fun exactCodeAndScope(){
        val rows=MercedesOlderSystemsReference.entries
        assertEquals(394,rows.size)
        assertEquals(90,rows.count{it.family==BulletinFamily.MB_LEGACY_ABS})
        assertEquals(116,rows.count{it.family==BulletinFamily.MB_LEGACY_INS})
        assertEquals(11,rows.count{it.family==BulletinFamily.MB_LEGACY_HZR})
        assertEquals(34,rows.count{it.family==BulletinFamily.MB_LEGACY_ZHE})
        assertEquals(110,rows.count{it.family==BulletinFamily.MB_LEGACY_WS})
        assertEquals(25,rows.count{it.family==BulletinFamily.MB_LEGACY_FLA})
        assertEquals(8,rows.count{it.family==BulletinFamily.MB_LEGACY_FTCO})
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        rows.forEach{
            assertEquals("manufacturer_display_code",TruckReferenceExport.bulletinFormat(it.family))
            assertFalse(MiniFullRepairCatalog.bulletin(it.family,it.code)!!.originalPageReviewed)
        }
        val abs=BulletinFamily.MB_LEGACY_ABS
        val ins=BulletinFamily.MB_LEGACY_INS
        assertTrue(MiniFullRepairCatalog.bulletin(abs,"3021")!!.wiring!!.contains("X3.9/8"))
        assertTrue(MiniFullRepairCatalog.bulletin(abs,"1609")!!.checks.any{it.contains("падение напряжения")})
        assertTrue(MiniFullRepairCatalog.bulletin(ins,"1101")!!.wiring!!.contains("X1.18/12 или X1.18/1"))
        assertNotNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_ZHE,"0000"))
        assertNotNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_FTCO,"001"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_FTCO,"0001"))
        assertNull(TruckBulletinCatalog.lookup(ins,"2050"))
        assertNull(TruckBulletinCatalog.lookup(abs,"3030"))
        assertTrue(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Axor").contains("bulletin:"+abs.name))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","SK").contains("bulletin:"+abs.name))
    }
}
