package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoD16RegionalReferenceTest {
    @Test fun exactCodeAndObservationNamespaces(){
        val rows=VolvoD16RegionalReference.entries
        assertEquals(18,rows.size)
        assertEquals(rows.size,rows.map{it.family to it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            assertNotNull(MiniModelWorkshopIndex.systemFor("bulletin:"+row.family.name))
            if(VolvoD16RegionalReference.isObservation(row.family)){
                assertEquals("observed_report_mid_code",TruckReferenceExport.bulletinFormat(row.family))
                assertNull(MiniFullRepairCatalog.bulletin(row.family,row.code))
                assertNull(MiniRepairKey.bulletin(row.family,row.code))
                assertNull(MiniRepairSnapshotBridge.forRow(TruckReferenceExportRow("bulletin:"+row.family.name,"observed_report_mid_code",row.code,row.description,row.source,row.family.scope)))
            }else{
                assertFalse(MiniFullRepairCatalog.bulletin(row.family,row.code)!!.originalPageReviewed)
                assertEquals("blink",TruckReferenceExport.bulletinFormat(row.family))
            }
        }
        val coverage=MiniModelCoverageIndex.forTruck("Volvo","FH16")
        assertEquals(14,coverage.scopedCodeObservations)
        assertEquals(4,coverage.scopedManualCodes)
        assertEquals(0,MiniModelCoverageIndex.forTruck("Volvo","FH16 Aero").scopedCodeObservations)
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_D16A_EDC_SAMPLE,"15"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_FH16_2010_OPUS_ENGINE,"MID 128 PID 98 FMI 3"))
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_D16A_EDC_SAMPLE,"3")!!.measurements.any{it.contains("выводы адаптера")})
    }
    @Test fun modelScopedSources(){
        val rows=VolvoRegionalModelReference.entries
        assertEquals(40,rows.size)
        assertEquals(rows.size,rows.map{it.id}.distinct().size)
        val c=TruckFamilyReferenceCatalog
        assertTrue(c.modelReferences("Volvo","VM",TruckSystem.ENGINE).any{it.name=="D8K 360"})
        assertTrue(c.modelReferences("Volvo","FM11",TruckSystem.ENGINE).any{it.name.contains("D11C")})
        assertTrue(c.modelReferences("Volvo","FH13",TruckSystem.ENGINE).any{it.name.contains("D13K")})
        assertTrue(c.modelReferences("Volvo","VNR Electric",TruckSystem.ENGINE).isEmpty())
        assertFalse(c.modelReferences("Volvo","FH",TruckSystem.ENGINE).any{it.name=="D16K 550/650/750"})
        assertEquals(46,VolvoModelReference.choices.count{MiniModelCoverageIndex.forTruck("Volvo",it).hasLinkedEvidence})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
