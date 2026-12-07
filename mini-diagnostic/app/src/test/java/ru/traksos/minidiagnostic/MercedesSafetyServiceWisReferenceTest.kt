package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesSafetyServiceWisReferenceTest {
    @Test fun exactCodeAndSafety(){
        val rows=MercedesSafetyServiceWisReference.entries
        assertEquals(174,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertEquals(30,rows.count{it.family==BulletinFamily.MB_WIS_SRS_BM963_964})
        assertEquals(55,rows.count{it.family==BulletinFamily.MB_WIS_MS_BM963_964})
        assertEquals(15,rows.count{it.family==BulletinFamily.MB_WIS_PPC_BM963_964})
        assertEquals(74,rows.count{it.family==BulletinFamily.MB_WIS_ASA_BM963_964})
        rows.forEach{
            assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(it.family))
            val card=MiniFullRepairCatalog.bulletin(it.family,it.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
        }
        val srs=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_SRS_BM963_964,"D21205")!!
        assertTrue(srs.checks.any{it.contains("Не измерять сопротивление пиропатрона")})
        assertFalse(srs.checks.any{it.contains("проверить целостность")})
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_PPC_BM963_964,"17F0E5")!!.wiring!!.contains("A56.X.2.2/1"))
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_MS_BM963_964,"FE2C3F")!!.checks.any{it.contains("Фактическое",true)})
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_ASA_BM963_964,"00F0ED")!!.checks.any{it.contains("не калибровать наугад")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_WIS_ASA_BM963_964,"F0ED"))
    }
}
