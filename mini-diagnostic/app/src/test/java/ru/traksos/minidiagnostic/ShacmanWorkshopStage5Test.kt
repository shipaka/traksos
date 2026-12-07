package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanWorkshopStage5Test {
    @Test fun exactRowsAreExportable(){
        val rows=ShacmanWorkshopStage5.entries
        assertEquals(46,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        for(r in rows){
            assertEquals(r,TruckBulletinCatalog.lookup(r.family,r.code))
            val export=TruckReferenceExportRow("bulletin:"+r.family.name,TruckReferenceExport.bulletinFormat(r.family),r.code,r.description,r.source,r.family.scope)
            assertNotNull(MiniModelWorkshopIndex.systemFor(export.family))
            val card=MiniRepairSnapshotBridge.forRow(export)!!
            assertTrue(card.checks.size>=3)
            assertNull(card.wiring)
            assertTrue(card.measurements.isEmpty())
        }
    }
    @Test fun chassisChannelsAndNoxStayScoped(){
        val f=BulletinFamily.SHACMAN_CHASSIS_NBR_REFERENCE
        val code="P150812 SPN 520452 FMI 5"
        val card=MiniFullRepairCatalog.bulletin(f,code)!!
        assertTrue(card.checks.any{it.contains("манометром")})
        assertTrue(card.checks.any{it.contains("механические опоры")})
        assertNull(TruckBulletinCatalog.lookup(f,"P150812"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.SHACMAN_ECAS_NBR_REFERENCE,code))
        val nox=MiniFullRepairCatalog.bulletin(BulletinFamily.WEICHAI_WISE13A_EXTENDED,"P013B84 SPN 3226 FMI 16")!!
        assertTrue(nox.checks.any{it.contains("цифровой NOx")})
    }
}
