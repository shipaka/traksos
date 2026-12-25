package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniCommercialEngineBulletinIntegrationTest {
    @Test fun existingPickerAndLookupSelectExactScope() {
        val families = BulletinFamily.entries.filter { it.name.startsWith("COMMERCIAL_") }
        assertEquals(7, families.size)
        assertEquals(18,families.sumOf(TruckBulletinCatalog::count))
        val current = BulletinFamily.COMMERCIAL_ISUZU_4HK1_MEX_2020
        val older = BulletinFamily.ISUZU_N_4HK1_DENSO_2011
        val exact = TruckBulletinCatalog.lookup(current,"P244B")!!
        val old = TruckBulletinCatalog.lookup(older,"P244B")!!
        assertTrue(exact.description.contains("DOC"))
        assertTrue(old.description.contains("DPF"))
        assertNotEquals(old.description,exact.description)
        assertNull(TruckBulletinCatalog.lookup(current,"P244B-00"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.COMMERCIAL_VOLVO_US10_US20,"P244B"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.COMMERCIAL_ISB67_B101_NA,"FC 555"))
        assertEquals("SPN 101 FMI 16",TruckBulletinCatalog.lookup(BulletinFamily.COMMERCIAL_ISB67_B101_NA,"SPN 101 FMI 16")!!.code)
    }
    @Test fun existingExportCarriesScopeSourceAndNoBroadRepair() {
        val rows=TruckReferenceExport.rows().filter { it.family.startsWith("bulletin:COMMERCIAL_") }
        assertEquals(18,rows.size)
        assertEquals(10,rows.count { it.format=="manufacturer_spn_fmi" })
        assertEquals(8,rows.count { it.format=="literal" })
        rows.forEach { row ->
            assertTrue(row.scope.isNotBlank())
            assertTrue(row.source.startsWith("https://"))
            val f=BulletinFamily.valueOf(row.family.removePrefix("bulletin:"))
            val help=MiniFullRepairCatalog.bulletin(f,row.code)!!
            assertFalse(help.originalPageReviewed)
            assertTrue(help.measurements.isEmpty())
            assertNull(help.wiring)
            assertTrue(help.materials.single().url == row.source)
            assertEquals(help,MiniRepairSnapshotBridge.forRow(row))
            assertNull(MiniRepairSnapshotBridge.forRow(row.copy(format="spn_fmi")))
        }
    }
}
