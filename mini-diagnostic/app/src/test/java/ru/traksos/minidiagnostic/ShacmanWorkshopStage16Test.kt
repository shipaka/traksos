package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage16Test {
    @Test fun exactNewEbsKeysRemainScoped(){
        val family=BulletinFamily.SHACMAN_EBS_NBR_REFERENCE
        val rows=ShacmanWorkshopStage16.entries
        assertEquals(57,rows.size)
        assertEquals(57,rows.distinctBy{it.code}.size)
        assertEquals(129,TruckBulletinCatalog.entries.count{it.family==family})
        assertFalse(rows.any{it.code=="B1F0300 SPN 927 FMI 0"||it.code=="B200300 SPN 928 FMI 0"})
        assertNull(TruckBulletinCatalog.lookup(family,"U3F0A00 SPN 2815 FMI 0"))
        for(r in rows){
            assertEquals(r,TruckBulletinCatalog.lookup(family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            assertEquals(TruckSystem.BRAKES,MiniModelWorkshopIndex.systemFor(export.family))
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(card.checks.size>=3)
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
    }
    @Test fun trailerAndInternalNetworkAreNotInterchangeable(){
        val family=BulletinFamily.SHACMAN_EBS_NBR_REFERENCE
        val trailer=MiniFullRepairCatalog.bulletin(family,"P0A0C00 SPN 3082 FMI 0")!!
        assertTrue(trailer.checks.any{it.contains("обмен ISO 11992 отдельно")})
        val internal=MiniFullRepairCatalog.bulletin(family,"P0A0E00 SPN 3594 FMI 0")!!
        assertTrue(internal.checks.any{it.contains("Не переносить процедуру ISO 11992")})
        val epm=MiniFullRepairCatalog.bulletin(family,"B220200 SPN 674 FMI 0")!!
        assertTrue(epm.checks.any{it.contains("внутренний сегмент EBS")})
        val mode=MiniFullRepairCatalog.bulletin(family,"U081300 SPN 5064 FMI 0")!!
        assertTrue(mode.checks.any{it.contains("стендовом режиме")})
    }
}
