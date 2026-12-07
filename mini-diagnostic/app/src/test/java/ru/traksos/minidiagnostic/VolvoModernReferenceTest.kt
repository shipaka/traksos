package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoModernReferenceTest {
    @Test fun exactScopedRows(){
        val rows=VolvoModernReference.entries
        assertEquals(109,rows.size)
        assertEquals(rows.size,rows.map{it.family to it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            assertNotNull(MiniModelWorkshopIndex.systemFor("bulletin:"+row.family.name))
            val observed=TruckReferenceExport.bulletinFormat(row.family)=="observed_autocom_report_code"
            val card=MiniFullRepairCatalog.bulletin(row.family,row.code)
            if(observed)assertNull(card) else {
                assertNotNull(card)
                assertEquals(row.family!=BulletinFamily.VOLVO_ACM_PCODE_SECONDARY,card!!.originalPageReviewed)
            }
        }
        assertEquals(71,rows.count{TruckReferenceExport.bulletinFormat(it.family)=="observed_autocom_report_code"})
        assertEquals(71,MiniModelCoverageIndex.forTruck("Volvo","FH").scopedCodeObservations)
        assertEquals(0,MiniModelCoverageIndex.forTruck("Volvo","FM").scopedCodeObservations)
        assertEquals(0,MiniModelCoverageIndex.forTruck("Volvo","FL").scopedCodeObservations)
    }
    @Test fun scenariosDoNotLeakAcrossGenerations(){
        val acm=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_ACM_RD21001,"P220A-1C")!!
        assertTrue(acm.measurements.any{it.contains("12,4–12,6 В")})
        assertTrue(acm.scope.contains("Не применять нормы к Euro 6"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_ACM_RD21001,"P220A-00"))
        val fuel=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_FUEL_RD19026,"P0087-00")!!
        assertTrue(fuel.checks.any{it.contains("совместно активным")})
        val rail=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_RAIL_FSB284070,"P0194-00")!!
        assertTrue(rail.checks.any{it.contains("23488939")&&it.contains("23502054")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_ACM_PCODE_SECONDARY,"P054600"))
        assertNull(MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_EMS,"P111D00"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_FH4_2014_AUTOCOM_EMS,"P111D-00"))
    }
}
