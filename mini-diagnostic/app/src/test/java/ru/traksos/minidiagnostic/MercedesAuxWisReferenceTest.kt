package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesAuxWisReferenceTest {
    @Test fun exactCodeAndPage(){
        val rows=MercedesAuxWisReference.entries
        assertEquals(331,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertEquals(130,rows.count{it.family==BulletinFamily.MB_WIS_CLCS_BM963_964})
        assertEquals(21,rows.count{it.family==BulletinFamily.MB_WIS_RCM_BM963_964})
        assertEquals(23,rows.count{it.family==BulletinFamily.MB_WIS_TCC_BM963_964})
        assertEquals(32,rows.count{it.family==BulletinFamily.MB_WIS_TCO_BM963_964})
        assertEquals(62,rows.count{it.family==BulletinFamily.MB_WIS_TPM_BM963_964})
        assertEquals(16,rows.count{it.family==BulletinFamily.MB_WIS_IAC_BM963_964})
        assertEquals(38,rows.count{it.family==BulletinFamily.MB_WIS_ITH_BM963_964})
        assertEquals(9,rows.count{it.family==BulletinFamily.MB_WIS_SAS_BM963_964})
        rows.forEach{
            assertTrue(it.source.contains("kaufmann.cl")&&it.code.matches(Regex("[0-9A-F]{6}")))
            assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(it.family))
            val card=MiniFullRepairCatalog.bulletin(it.family,it.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
        }
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_WIS_TCO_BM963_964,"2180"))
        assertTrue(TruckBulletinCatalog.lookup(BulletinFamily.MB_WIS_CLCS_BM963_964,"BC0604")!!.source.endsWith("#page=35"))
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_TPM_BM963_964,"FFF3E0")!!.checks.any{it.contains("остановиться")})
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_CLCS_BM963_964,"13F9E7")!!.checks.any{it.contains("фиксации")})
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_ITH_BM963_964,"0AF0E7")!!.checks.any{it.contains("не обходить")})
        val circulation=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_ITH_BM963_964,"1EF0E6")!!
        assertTrue(circulation.measurements.any{it.contains("Циркуляция ОЖ")})
        assertFalse(circulation.measurements.any{it.contains("подача топлива")})
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_TCO_BM963_964,"002452")!!.checks.any{it.contains("не нарушать пломбы")})
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:MB_WIS_CLCS_BM963_964"))
    }
}
