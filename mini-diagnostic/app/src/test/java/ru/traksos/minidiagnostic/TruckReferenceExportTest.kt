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
    @Test fun projectedRepairMaterialsRespectServerSchema() {
        val rows=TruckReferenceExport.rows()
        val mr=rows.single{it.family=="bulletin:MB_LEGACY_MR"&&it.code=="0308"}
        val local=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"0308")!!
        val projected=MiniRepairSnapshotBridge.forRow(mr)!!
        assertTrue(projected.materials.size<=16)
        assertTrue(projected.materials.all{it.url.startsWith("https://")})
        assertTrue(local.materials.map{it.url}.containsAll(projected.materials.map{it.url}))
        assertTrue(rows.mapNotNull{MiniRepairSnapshotBridge.forRow(it)}.all{it.materials.size<=16})
        assertEquals(local,MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"0308"))
    }
}
