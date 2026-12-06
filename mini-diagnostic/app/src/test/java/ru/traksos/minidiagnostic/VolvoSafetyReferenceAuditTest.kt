package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class VolvoSafetyReferenceAuditTest {
    @Test fun allRestrictedRowsRemainSearchableButHaveNoUnverifiedNumbers(){
        val families=VolvoSafetyReferenceAudit.families
        assertEquals(6,families.size)
        val rows=TruckBulletinCatalog.entries.filter{it.family in families}
        assertEquals(605,rows.size)
        for(row in rows){
            assertTrue(row.description.startsWith("Предварительно: "))
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)!!
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertEquals(listOf(VolvoSafetyReferenceAudit.NOTICE),card.measurements)
            assertTrue(card.checks.isNotEmpty())
            val export=TruckReferenceExportRow("bulletin:"+row.family.name,TruckReferenceExport.bulletinFormat(row.family),row.code,row.description,row.source,row.family.scope)
            assertEquals(card.measurements,MiniRepairSnapshotBridge.forRow(export)!!.measurements)
            assertTrue(VolvoSafetyReferenceAudit.restricted(export.family))
        }
    }
    @Test fun guardIsNamespaceScopedAndDoesNotAffectOtherManuals(){
        assertFalse(VolvoSafetyReferenceAudit.restricted("vendor:VOLVO_MID136_EBS_ACU"))
        assertFalse(VolvoSafetyReferenceAudit.restricted("bulletin:VOLVO_MID136_EBS_ACU_UNKNOWN"))
        assertFalse(VolvoSafetyReferenceAudit.restricted("bulletin:VOLVO_MID140_GROUP28_NA"))
        assertFalse(VolvoSafetyReferenceAudit.restricted("bulletin:WABCO_MBSP"))
        val verified=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_MID140_GROUP28_NA,"MID 140 PID 158 FMI 4")!!
        assertTrue(verified.originalPageReviewed)
        assertTrue(verified.measurements.any{it.contains("11 В")})
    }
}
