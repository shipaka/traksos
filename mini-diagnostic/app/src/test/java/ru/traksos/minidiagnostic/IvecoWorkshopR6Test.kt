package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class IvecoWorkshopR6Test {
    @Test fun exactBrakeCodesAndNoInventedValues(){
        val f=BulletinFamily.IVECO_LA_WABCO_D_ET_TN_440_24
        val rows=TruckBulletinCatalog.entries.filter{it.family==f}
        assertEquals(95,rows.size)
        assertEquals(95,rows.map{it.code}.distinct().size)
        assertEquals(48,rows.count{it.code.matches(Regex("HEX 40B0[1-4] FMI [0-9]{2}"))})
        assertTrue(rows.all{MiniFullRepairCatalog.bulletin(f,it.code)?.let{r->r.originalPageReviewed&&r.checks.size==3&&r.measurements.isEmpty()&&r.wiring==null}==true})
        assertTrue(TruckBulletinCatalog.lookup(f,"HEX 40BE7 FMI 09")!!.description.contains("ETC коробки передач или EEC1"))
        assertNull(TruckBulletinCatalog.lookup(f,"HEX 40B16 FMI 08"))
        assertNull(TruckBulletinCatalog.lookup(f,"SPN 40B01 FMI 01"))
        assertNull(TruckBulletinCatalog.lookup(f,"HEX 40B07 FMI 04"))
        assertTrue(MiniFullRepairCatalog.bulletin(f,"HEX 40B01 FMI 02")!!.checks.first().contains("Не допустимая разница шин"))
        assertEquals(TruckSystem.BRAKES,MiniModelWorkshopIndex.systemFor("bulletin:"+f.name))
        assertEquals("manufacturer_spn_fmi",TruckReferenceExport.bulletinFormat(f))
        assertFalse(MiniModelWorkshopIndex.modelLinked("IVECO","Stralis").contains("bulletin:"+f.name))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
