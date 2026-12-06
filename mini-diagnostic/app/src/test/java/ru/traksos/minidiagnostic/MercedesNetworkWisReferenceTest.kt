package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesNetworkWisReferenceTest {
    @Test fun exactCodeAndScope(){
        val rows=MercedesNetworkWisReference.entries
        val g=BulletinFamily.MB_WIS_CGW_BM963_964
        val v=BulletinFamily.MB_WIS_VRDU_BM963_964
        val b=BulletinFamily.MB_WIS_BESO_BM963_964
        assertEquals(108,rows.size)
        assertEquals(42,rows.count{it.family==BulletinFamily.MB_WIS_CGW_BM963_964})
        assertEquals(51,rows.count{it.family==BulletinFamily.MB_WIS_VRDU_BM963_964})
        assertEquals(15,rows.count{it.family==BulletinFamily.MB_WIS_BESO_BM963_964})
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        rows.forEach{
            assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(it.family))
            assertFalse(MiniFullRepairCatalog.bulletin(it.family,it.code)!!.originalPageReviewed)
        }
        assertTrue(MiniFullRepairCatalog.bulletin(g,"F6FCEE")!!.location.contains("CAN 10"))
        assertTrue(MiniFullRepairCatalog.bulletin(g,"FBFCEE")!!.location.contains("CAN 1"))
        assertTrue(MiniFullRepairCatalog.bulletin(v,"FAFAE3")!!.checks.any{it.contains("LVDS")})
        assertNull(TruckBulletinCatalog.lookup(v,"EBFEE9"))
        assertNull(TruckBulletinCatalog.lookup(v,"FBFAE3"))
        val card=MiniFullRepairCatalog.bulletin(b,"31F1E3")!!
        assertTrue(card.wiring!!.contains("A33.X3.16/3 — A7.X23.12/12"))
        assertTrue(card.measurements.any{it.contains("800 мс")})
        assertTrue(card.checks.any{it.contains("Не обходить")})
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+g.name))
    }
}
