package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesWave2ReferenceTest {
    @Test fun exactCodeAndModule() {
        val rows=MercedesWave2Reference.entries
        assertEquals(86,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertNotNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_MP4_ACM,"041103"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_MP4_ACM,"41103"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_MP4_MCM,"041103"))
        assertNotEquals(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_BS,"4040")!!.description,TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_NR,"4040")!!.description)
        assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(BulletinFamily.MB_MP4_MCM))
    }
    @Test fun linkedModelsAndRepairCards() {
        assertTrue(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 4").contains("bulletin:MB_MP4_MCM"))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 4").contains("bulletin:MB_LEGACY_MR"))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:MB_MP4_MCM"))
        for(row in MercedesWave2Reference.entries) {
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertTrue(card.checks.isNotEmpty())
            assertFalse(card.originalPageReviewed)
        }
    }
}
