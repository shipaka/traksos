package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class IvecoWorkshopR4Test {
    @Test fun exactNamespaceAndCards(){
        val f=BulletinFamily.IVECO_LA_EDC7UC31_ET_TN_440_24
        val rows=TruckBulletinCatalog.entries.filter{it.family==f}
        assertEquals(288,rows.size)
        assertEquals(rows.size,rows.map{it.code}.distinct().size)
        assertTrue(rows.all{it.code.matches(Regex("HEX [0-9A-F]{5} FMI [0-9]{2}"))})
        assertTrue(rows.all{MiniFullRepairCatalog.bulletin(f,it.code)?.let{r->r.originalPageReviewed&&r.checks.size==2&&r.measurements.isEmpty()&&r.wiring==null}==true})
        assertNotNull(TruckBulletinCatalog.lookup(f,"HEX 10061 FMI 02"))
        assertNull(TruckBulletinCatalog.lookup(f,"HEX 10061 FMI 05"))
        assertNull(TruckBulletinCatalog.lookup(f,"SPN 10061 FMI 02"))
        assertNull(TruckBulletinCatalog.lookup(f,"10061"))
        assertTrue(TruckBulletinCatalog.lookup(f,"HEX 100A3 FMI 12")!!.description.contains("не готов"))
        assertTrue(TruckBulletinCatalog.lookup(f,"HEX 1001F FMI 12")!!.description.contains("катализатором"))
        assertEquals("manufacturer_spn_fmi",TruckReferenceExport.bulletinFormat(f))
        assertEquals(TruckSystem.ENGINE,MiniModelWorkshopIndex.systemFor("bulletin:"+f.name))
        assertFalse(MiniModelWorkshopIndex.modelLinked("IVECO","Stralis").contains("bulletin:"+f.name))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
