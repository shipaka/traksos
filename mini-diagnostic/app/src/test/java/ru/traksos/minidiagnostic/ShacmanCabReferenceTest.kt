package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanCabReferenceTest {
    @Test fun exactRowsAreUniqueAndExportable(){
        val rows=ShacmanCabReference.entries
        assertEquals(65,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        for(r in rows){
            assertEquals(r,TruckBulletinCatalog.lookup(r.family,r.code))
            assertEquals("extended_dtc_spn_fmi",TruckReferenceExport.bulletinFormat(r.family))
            assertNotNull(MiniModelWorkshopIndex.systemFor("bulletin:"+r.family.name))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(card.checks.size>=3)
            assertFalse(card.originalPageReviewed)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
    }
    @Test fun candidatesAreNotModelEvidence(){
        val families=MiniModelWorkshopIndex.bundled
        val candidates=MiniModelWorkshopIndex.brandCandidates("Shacman",families)
        assertTrue(candidates.contains("bulletin:SHACMAN_BCM_NBR_REFERENCE"))
        assertTrue(candidates.contains("bulletin:SHACMAN_TPMS_NBR_REFERENCE"))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Shacman","X6000",families).contains("bulletin:SHACMAN_BCM_NBR_REFERENCE"))
        val volvo=MiniModelWorkshopIndex.brandCandidates("Volvo",families)
        assertTrue(volvo.isNotEmpty())
        assertTrue(volvo.all{it.startsWith("bulletin:VOLVO_")||it.startsWith("vendor:VOLVO_")})
        assertTrue(volvo.intersect(candidates).isEmpty())
    }
    @Test fun tpmsAndAdasDoNotInventResistanceOrPressure(){
        val tpms=MiniFullRepairCatalog.bulletin(BulletinFamily.SHACMAN_TPMS_NBR_REFERENCE,"B100404 SPN 521083 FMI 4")!!
        assertTrue(tpms.checks.any{it.contains("манометром")})
        assertTrue(tpms.checks.any{it.contains("батареи")})
        val adas=MiniFullRepairCatalog.bulletin(BulletinFamily.SHACMAN_ADAS_NBR_REFERENCE,"P150304 SPN 521312 FMI 15")!!
        assertTrue(adas.checks.any{it.contains("стенде")})
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.SHACMAN_ADAS_NBR_REFERENCE,"P150304"))
    }
}
