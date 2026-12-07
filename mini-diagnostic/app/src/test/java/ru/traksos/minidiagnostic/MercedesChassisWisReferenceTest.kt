package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesChassisWisReferenceTest {
    @Test fun exactCodeAndScope(){
        val rows=MercedesChassisWisReference.entries
        val s=BulletinFamily.MB_WIS_SCH_BM963_964
        val d=BulletinFamily.MB_WIS_DCMP_BM963_964
        assertEquals(251,rows.size)
        assertEquals(209,rows.count{it.family==s})
        assertEquals(42,rows.count{it.family==d})
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        rows.forEach{
            assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(it.family))
            assertFalse(MiniFullRepairCatalog.bulletin(it.family,it.code)!!.originalPageReviewed)
        }
        assertNull(TruckBulletinCatalog.lookup(s,"F6F1E3"))
        assertTrue(MiniFullRepairCatalog.bulletin(s,"C4F2E5")!!.checks.any{it.contains("розетку тягача")})
        assertTrue(MiniFullRepairCatalog.bulletin(s,"F2F2E4")!!.checks.any{it.contains("LIN 6")})
        assertTrue(MiniFullRepairCatalog.bulletin(s,"50F1E3")!!.checks.any{it.contains("Опустить платформу")})
        assertTrue(MiniFullRepairCatalog.bulletin(d,"51F0E3")!!.wiring!!.contains("A17.X2.32/16 — M10.X1.6/5"))
        assertFalse(MiniFullRepairCatalog.bulletin(d,"51F0E3")!!.wiring!!.contains("A16.X2"))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+s.name))
    }
}
