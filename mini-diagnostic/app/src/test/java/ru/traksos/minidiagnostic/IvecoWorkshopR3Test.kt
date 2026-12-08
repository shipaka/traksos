package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class IvecoWorkshopR3Test {
    @Test fun exactEditionAndCompleteCards(){
        val f=BulletinFamily.IVECO_EUROCARGO_TECTOR_EDC7_SW33_1
        val rows=TruckBulletinCatalog.entries.filter{it.family==f}
        assertEquals(60,rows.size)
        assertEquals(60,rows.map{it.code}.distinct().size)
        val cards=rows.map{MiniFullRepairCatalog.bulletin(f,it.code)!!}
        assertTrue(cards.all{it.checks.isNotEmpty()&&it.originalPageReviewed})
        assertEquals(13,cards.count{it.measurements.isNotEmpty()&&it.wiring!=null})
        assertNull(TruckBulletinCatalog.lookup(f,"0B"))
        assertNull(TruckBulletinCatalog.lookup(f,"4.6"))
        assertTrue(TruckBulletinCatalog.lookup(f,"2.6")!!.description.contains("масла"))
        assertTrue(TruckBulletinCatalog.lookup(BulletinFamily.IVECO_EDC_BLINK_MS62_REFERENCE,"2.6")!!.description.contains("тормоза"))
        assertTrue(MiniFullRepairCatalog.bulletin(f,"5.1")!!.wiring!!.contains("13A/9A"))
        assertTrue(MiniFullRepairCatalog.bulletin(f,"5.6")!!.wiring!!.contains("10A/15A"))
        assertEquals("blink",TruckReferenceExport.bulletinFormat(f))
        assertEquals(60,MiniModelCoverageIndex.forTruck("IVECO","Eurocargo Tector (EDC7 SW 3.3_1)").scopedManualCodes)
        assertEquals(0,MiniModelCoverageIndex.forTruck("IVECO","Eurocargo").scopedManualCodes)
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
