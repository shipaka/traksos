package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class IvecoWorkshopR5Test {
    @Test fun exactNamespaceVersionAndRepair(){
        val f=BulletinFamily.IVECO_LA_DCU15_V74_ET_TN_440_24
        val rows=TruckBulletinCatalog.entries.filter{it.family==f}
        assertEquals(234,rows.size)
        assertEquals(rows.size,rows.map{it.code}.distinct().size)
        assertTrue(rows.all{it.code.matches(Regex("HEX 003D[0-9A-F]{2} FMI [0-9]{2}"))})
        assertTrue(rows.all{MiniFullRepairCatalog.bulletin(f,it.code)?.let{r->r.originalPageReviewed&&r.checks.size==2&&r.measurements.isEmpty()&&r.wiring==null}==true})
        assertTrue(TruckBulletinCatalog.lookup(f,"HEX 003D24 FMI 04")!!.description.contains("повышено"))
        assertNull(TruckBulletinCatalog.lookup(f,"HEX 003D24 FMI 00"))
        assertNull(TruckBulletinCatalog.lookup(f,"HEX 003D14 FMI 00"))
        assertNull(TruckBulletinCatalog.lookup(f,"HEX 3D24 FMI 04"))
        assertNull(TruckBulletinCatalog.lookup(f,"SPN 003D24 FMI 04"))
        assertTrue(TruckBulletinCatalog.lookup(f,"HEX 003D74 FMI 02")!!.description.contains("Версия в строке не указана"))
        assertEquals(TruckSystem.AFTERTREATMENT,MiniModelWorkshopIndex.systemFor("bulletin:"+f.name))
        assertEquals("manufacturer_spn_fmi",TruckReferenceExport.bulletinFormat(f))
        assertFalse(MiniModelWorkshopIndex.modelLinked("IVECO","Stralis").contains("bulletin:"+f.name))
    }
}
