package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class IvecoWorkshopR8Test {
    @Test fun exactFamiliesAndRepair(){
        val families=listOf(BulletinFamily.IVECO_LA_MET_ET_TN_440_24,BulletinFamily.IVECO_LA_CLC_ET_TN_440_24,BulletinFamily.IVECO_LA_EST42_ET_TN_440_24)
        val counts=listOf(51,38,38)
        val systems=listOf(TruckSystem.BODY,TruckSystem.BODY,TruckSystem.RETARDER)
        for(i in families.indices){
            val f=families[i]
            val rows=TruckBulletinCatalog.entries.filter{it.family==f}
            assertEquals(counts[i],rows.size)
            assertEquals(rows.size,rows.map{it.code}.distinct().size)
            assertTrue(rows.all{MiniFullRepairCatalog.bulletin(f,it.code)?.let{r->r.originalPageReviewed&&r.checks.size==3&&r.measurements.isEmpty()&&r.wiring==null}==true})
            assertEquals(systems[i],MiniModelWorkshopIndex.systemFor("bulletin:"+f.name))
            assertEquals("manufacturer_spn_fmi",TruckReferenceExport.bulletinFormat(f))
            assertFalse(MiniModelWorkshopIndex.modelLinked("IVECO","Stralis").contains("bulletin:"+f.name))
        }
        assertNull(TruckBulletinCatalog.lookup(families[0],"HEX 26D57 FMI 05"))
        assertNull(TruckBulletinCatalog.lookup(families[0],"HEX 26D57 FMI 06"))
        assertTrue(MiniFullRepairCatalog.bulletin(families[0],"HEX 26D6C FMI 05")!!.checks.first().contains("40 мА"))
        assertTrue(TruckBulletinCatalog.lookup(families[1],"HEX 41916 FMI 25")!!.description.contains("приёме"))
        assertNull(TruckBulletinCatalog.lookup(families[1],"HEX 41916 FMI 19"))
        assertTrue(TruckBulletinCatalog.lookup(families[2],"HEX 41001 FMI 05")!!.description.contains("массу"))
        assertNull(TruckBulletinCatalog.lookup(families[2],"HEX 41001 FMI 04"))
        assertTrue(MiniFullRepairCatalog.bulletin(families[2],"HEX 41007 FMI 05")!!.checks.first().contains("без MUX"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
