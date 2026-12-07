package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesRemainingWisReferenceTest {
    @Test fun exactCodeAndScope(){
        val rows=MercedesRemainingWisReference.entries
        assertEquals(55,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertEquals(14,rows.count{it.family==BulletinFamily.MB_WIS_EIS_BM963_964})
        assertEquals(29,rows.count{it.family==BulletinFamily.MB_WIS_ATA_BM963_964})
        assertEquals(11,rows.count{it.family==BulletinFamily.MB_WIS_TP_BM963_964})
        assertEquals(1,rows.count{it.family==BulletinFamily.MB_WIS_COM_BM963_964})
        rows.forEach{
            assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(it.family))
            assertFalse(MiniFullRepairCatalog.bulletin(it.family,it.code)!!.originalPageReviewed)
        }
        val t=BulletinFamily.MB_WIS_TP_BM963_964
        assertNotNull(TruckBulletinCatalog.lookup(t,"10F5FF"))
        assertNull(TruckBulletinCatalog.lookup(t,"10F5FFF"))
        assertNotNull(TruckBulletinCatalog.lookup(t,"85F1FF"))
        assertNull(TruckBulletinCatalog.lookup(t,"85F1FFF"))
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_EIS_BM963_964,"71F0E2")!!.checks.any{it.contains("Не обходить авторизацию")})
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_COM_BM963_964,"FE269F")!!.checks.any{it.contains("Не отключать сетевой экран")})
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+t.name))
    }
    @Test fun hardwareSpecificPsm(){
        val h=MercedesPsmHardwareReference
        assertEquals(12,h.entries.size)
        assertEquals(2,h.entries.count{it.reduced})
        assertTrue(h.lookup("A 000 446 35 46")!!.reduced)
        assertFalse(h.lookup("A0004463446")!!.reduced)
        assertEquals(11,h.lookup("A0004463846")!!.diagnosisVersion)
        assertNull(h.lookup("A0004463946"))
        assertTrue(h.absentPin("X1.18",4))
        assertTrue(h.absentPin("X4.18",15))
        assertFalse(h.absentPin("X4.18",16))
        val card=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_PSM_BM963_964,"A0F5E4")!!
        assertTrue(card.checks.any{it.contains("A 000 446 35 46")})
        assertTrue(card.measurements.any{it.contains("400 мкс")})
        assertTrue(card.materials.any{it.url.endsWith("si5421w0040a")})
        assertFalse(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_PSM,"2020")!!.checks.any{it.contains("A 000 446 35 46")})
    }
}
