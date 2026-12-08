package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesLegacyWorkshopBrowseTest {
    @Test fun exactLegacyFamiliesAndSystems() {
        val all=MercedesLegacyWorkshopBrowse.families("Mercedes-Benz",TruckSystem.UNKNOWN)
        assertEquals(16,all.size)
        assertEquals(all.size,all.distinct().size)
        assertTrue(MercedesLegacyWorkshopBrowse.families("Volvo",TruckSystem.UNKNOWN).isEmpty())
        assertTrue(MercedesLegacyWorkshopBrowse.families(null,TruckSystem.BRAKES).contains(BulletinFamily.MB_BS_ATEGO2_REFERENCE))
        assertFalse(MercedesLegacyWorkshopBrowse.families(null,TruckSystem.BRAKES).contains(BulletinFamily.MB_LEGACY_GS))
    }
    @Test fun noCodeRequiredAndRepairUsesExactTable() {
        val family=BulletinFamily.MB_LEGACY_MR
        val rows=MercedesLegacyWorkshopBrowse.rows(family,"")
        assertEquals(TruckBulletinCatalog.count(family),rows.size)
        assertTrue(rows.isNotEmpty())
        assertTrue(rows.all{it.family==family})
        val row=rows.first()
        assertEquals(MiniFullRepairCatalog.bulletin(family,row.code),MercedesLegacyWorkshopBrowse.repair(family,row.code))
        assertNull(MercedesLegacyWorkshopBrowse.repair(family,"not-a-code"))
        assertTrue(MercedesLegacyWorkshopBrowse.rows(BulletinFamily.MB_GSII_TEACH_930_934,"").all{it.code.startsWith("GS ")})
    }
    @Test fun gmContactGroupsDoNotMixNetworks() {
        val rows=MercedesLegacyWorkshopBrowse.gmCards()
        assertEquals(433,rows.size)
        assertEquals(15,rows.count{it.group=="X11.15"})
        assertEquals(321,rows.count{it.group.startsWith("A7 ")})
        assertEquals(19,rows.count{it.group=="Неисправности · GM и прицеп"})
        val x25=rows.single{it.title.startsWith("A7 X25/14 ·")}
        val x11=rows.single{it.title.startsWith("X11.15/14 ·")}
        assertTrue(x25.title.contains("не CAN"))
        assertTrue(x11.title.contains("CAN-H"))
        assertFalse(MercedesLegacyWorkshopBrowse.gmAvailable("Volvo",TruckSystem.BODY))
    }
    @Test fun modernFamiliesAreSeparateAndComplete() {
        val all=MercedesLegacyWorkshopBrowse.modernFamilies("Mercedes-Benz",TruckSystem.UNKNOWN)
        val expected=BulletinFamily.entries.filter { it.name.startsWith("MB_WIS_")||it.name.startsWith("MB_MP4_") }
        assertEquals(expected.toSet(),all.toSet())
        assertEquals(40,all.size)
        assertTrue(MercedesLegacyWorkshopBrowse.modernFamilies("MAN",TruckSystem.UNKNOWN).isEmpty())
        assertTrue(all.intersect(MercedesLegacyWorkshopBrowse.families(null,TruckSystem.UNKNOWN).toSet()).isEmpty())
        for(f in all){
            val rows=MercedesLegacyWorkshopBrowse.rows(f,"")
            assertEquals(TruckBulletinCatalog.count(f),rows.size)
            assertTrue(rows.isNotEmpty())
            assertTrue(rows.all{it.family==f})
        }
    }
    @Test fun modernSuppliersKeepExactRepairKeys() {
        val w=BulletinFamily.MB_WIS_EBS_WABCO_BM963_964
        val k=BulletinFamily.MB_WIS_EBS_KNORR_BM963_964
        val brakes=MercedesLegacyWorkshopBrowse.modernFamilies(null,TruckSystem.BRAKES)
        assertTrue(brakes.containsAll(listOf(w,k,BulletinFamily.MB_WIS_EAPU_HALDEX_2020,BulletinFamily.MB_WIS_EAPU_KNORR_2020)))
        for(f in listOf(w,k)){
            val row=MercedesLegacyWorkshopBrowse.rows(f,"").first()
            assertEquals(MiniFullRepairCatalog.bulletin(f,row.code),MercedesLegacyWorkshopBrowse.repair(f,row.code))
        }
    }
    @Test fun disputedSocketContactsDoNotDisplayAssumedRoutes() {
        val rows=MercedesLegacyWorkshopBrowse.gmCards()
        for(pin in listOf(1,2,5,6)){
            val c=rows.single{it.title.startsWith("X11.15/"+pin+" ·")}
            assertTrue(c.title.contains("конфликт"))
            assertFalse(c.details.any{it.startsWith("Сопоставление по функции:")})
            assertFalse(c.details.any{it.startsWith("Историческая учебная нагрузка:")})
        }
    }
    @Test fun fuseRatingsAndUnknownValuesRemainExplicit() {
        val rows=MercedesLegacyWorkshopBrowse.gmCards()
        assertEquals(60,rows.count{it.group.startsWith("Предохранители · ")})
        assertEquals(6,rows.count{it.group.startsWith("Реле · ")})
        assertEquals(12,rows.count{it.group=="Неисправности · питание"})
        val f9=rows.single{it.title.startsWith("A7/F9 ·")}
        assertTrue(f9.details.any{it.contains("Расхождение источников")})
        assertTrue(rows.single{it.title.startsWith("A1/F1 ·")}.details.any{it.contains("Номинал не установлен")})
    }
}
