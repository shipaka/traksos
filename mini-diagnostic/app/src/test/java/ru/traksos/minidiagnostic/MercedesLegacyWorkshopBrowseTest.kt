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
        assertEquals(68,rows.size)
        assertEquals(15,rows.count{it.group=="X11.15"})
        assertEquals(43,rows.count{it.group.startsWith("A7 ")})
        assertEquals(10,rows.count{it.group=="Неисправности · GM и прицеп"})
        val x25=rows.single{it.title.startsWith("A7 X25/14 ·")}
        val x11=rows.single{it.title.startsWith("X11.15/14 ·")}
        assertTrue(x25.title.contains("не CAN"))
        assertTrue(x11.title.contains("CAN-H"))
        assertFalse(MercedesLegacyWorkshopBrowse.gmAvailable("Volvo",TruckSystem.BODY))
    }
}
