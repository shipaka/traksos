package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class VolvoVectroReferenceTest {
    @Test fun exactRowsAndSeparateFormats(){
        val rows=VolvoVectroReference.entries
        assertEquals(181,rows.size)
        assertEquals(rows.size,rows.map{it.family to it.code}.distinct().size)
        for(row in rows){
            assertEquals(row,TruckBulletinCatalog.lookup(row.family,row.code))
            assertEquals(TruckSystem.ENGINE,MiniModelWorkshopIndex.systemFor("bulletin:"+row.family.name))
            assertFalse(MiniFullRepairCatalog.bulletin(row.family,row.code)!!.originalPageReviewed)
        }
        assertEquals("blink",TruckReferenceExport.bulletinFormat(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,"41"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"18"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_TD_EDC_SECONDARY,"15"))
        assertEquals(17,MiniModelCoverageIndex.forTruck("Volvo","FH12").scopedManualCodes)
    }
    @Test fun engineSpecificSensors(){
        val d=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_VECTRO2_D7C,"MID 128 SID 21 FMI 2")!!
        assertTrue(d.location.contains("иглы"))
        assertTrue(d.measurements.any{it.contains("65–165 Ом")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_VECTRO2_D12BC,"MID 128 SID 21 FMI 2"))
        val b=MiniFullRepairCatalog.bulletin(BulletinFamily.VOLVO_VECTRO2_D12BC,"MID 128 SID 21 FMI 3")!!
        assertTrue(b.measurements.any{it.contains("775–945 Ом")})
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_VECTRO2_D7C,"MID 128 SID 1 FMI 2"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.VOLVO_VECTRO2_COMMON,"MID 128 PID 94 FMI 1"))
    }
}
