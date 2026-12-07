package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesAcmEbsWisReferenceTest {
    @Test fun exactSourceAndSupplierBoundaries(){
        val rows=MercedesAcmEbsWisReference.entries
        val acm=BulletinFamily.MB_WIS_ACM_BM963_964
        val w=BulletinFamily.MB_WIS_EBS_WABCO_BM963_964
        val k=BulletinFamily.MB_WIS_EBS_KNORR_BM963_964
        assertEquals(880,rows.size)
        assertEquals(192,rows.count{it.family==acm})
        assertEquals(269,rows.count{it.family==w})
        assertEquals(419,rows.count{it.family==k})
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertTrue(rows.all{it.source.contains("kaufmann.cl")&&it.code.matches(Regex("[0-9A-F]{6}"))})
        assertTrue(TruckBulletinCatalog.lookup(w,"170305")!!.description.contains("обрыв"))
        assertTrue(TruckBulletinCatalog.lookup(k,"170305")!!.description.contains("нет сигнала"))
        assertTrue(TruckBulletinCatalog.lookup(acm,"081104")!!.description.contains("сверки"))
        assertNull(TruckBulletinCatalog.lookup(k,"150303"))
        assertNull(TruckBulletinCatalog.lookup(acm,"81104"))
        rows.forEach{
            val card=MiniFullRepairCatalog.bulletin(it.family,it.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
            assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(it.family))
        }
        assertTrue(MiniFullRepairCatalog.bulletin(acm,"AE0C0F")!!.checks.any{it.contains("остановиться")})
        assertTrue(MiniFullRepairCatalog.bulletin(k,"170305")!!.checks.any{it.contains("Z1G")})
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+k.name))
    }
}
