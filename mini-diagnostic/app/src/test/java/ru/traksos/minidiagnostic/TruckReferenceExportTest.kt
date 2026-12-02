package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckReferenceExportTest {
    @Test fun allRowsKeepFamilyCodeAndProvenance() {
        val rows=TruckReferenceExport.rows()
        assertEquals(TruckVendorDtcCatalog.entries.size+TruckBulletinCatalog.entries.size,rows.size)
        assertTrue(rows.all { it.source.startsWith("https://") && it.scope.isNotBlank() })
        assertTrue(rows.any { it.family=="bulletin:MB_LEGACY_GS" && it.code=="0160" })
        assertTrue(rows.any { it.family=="vendor:WABCO_OPTIRIDE_12V" && it.code=="SPN 274430 FMI 2 SID 254" })
        assertEquals(rows,TruckReferenceExport.rows())
    }
}
