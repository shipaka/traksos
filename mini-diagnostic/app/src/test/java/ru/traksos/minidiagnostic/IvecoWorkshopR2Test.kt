package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class IvecoWorkshopR2Test {
    @Test fun exactPanelNamespaceAndRepair(){
        val f=BulletinFamily.IVECO_STRALIS_2008_MS62_P142V63
        val rows=TruckBulletinCatalog.entries.filter{it.family==f}
        assertEquals(43,rows.size)
        assertEquals(rows.size,rows.map{it.code}.distinct().size)
        assertTrue(rows.all{MiniFullRepairCatalog.bulletin(f,it.code)?.checks?.isNotEmpty()==true})
        assertTrue(TruckBulletinCatalog.lookup(f,"0b")!!.description.contains("скорости"))
        assertNull(TruckBulletinCatalog.lookup(f,"B"))
        assertNull(TruckBulletinCatalog.lookup(f,"1.1"))
        assertNull(TruckBulletinCatalog.lookup(f,"4000B"))
        assertEquals("manufacturer_display_code",TruckReferenceExport.bulletinFormat(f))
        assertEquals(43,MiniModelCoverageIndex.forTruck("IVECO","Stralis Multiplex 2008 (MS6.2 P142v63)").scopedManualCodes)
        assertEquals(0,MiniModelCoverageIndex.forTruck("IVECO","Stralis").scopedManualCodes)
        assertEquals(40,MiniModelCoverageIndex.forTruck("IVECO","EuroTech MP/MH Cursor").scopedManualCodes)
    }
    @Test fun valuesNeverTransferToNewStralis(){
        val old=MiniFullRepairCatalog.bulletin(BulletinFamily.IVECO_EDC_BLINK_MS62_REFERENCE,"1.4")!!
        assertTrue(old.measurements.any{it.contains("5 В")})
        assertFalse(old.originalPageReviewed)
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.IVECO_STRALIS_2008_MS62_P142V63,"0E")!!.measurements.isEmpty())
        assertEquals(18,IvecoWorkshopR2.systems.size)
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
