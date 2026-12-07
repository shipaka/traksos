package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class IvecoWorkshopR7Test {
    @Test fun distinctBodyGenerationsAndScopedConditions(){
        val a=BulletinFamily.IVECO_LA_IBC2_ET_TN_440_24; val b=BulletinFamily.IVECO_LA_IBC3_ET_TN_440_24
        val rows=TruckBulletinCatalog.entries.filter{it.family==a||it.family==b}
        assertEquals(63,rows.count{it.family==a})
        assertEquals(85,rows.count{it.family==b})
        assertEquals(148,rows.map{it.family to it.code}.distinct().size)
        assertTrue(rows.all{MiniFullRepairCatalog.bulletin(it.family,it.code)?.let{r->r.originalPageReviewed&&r.checks.size==3&&r.measurements.isEmpty()&&r.wiring==null}==true})
        assertTrue(TruckBulletinCatalog.lookup(a,"HEX 2210C FMI 05")!!.description.contains("прицепа"))
        assertTrue(TruckBulletinCatalog.lookup(b,"HEX 2210C FMI 02")!!.description.contains("BCB"))
        assertNull(TruckBulletinCatalog.lookup(a,"HEX 2210C FMI 02"))
        assertNull(TruckBulletinCatalog.lookup(b,"HEX 2210C FMI 05"))
        assertNull(TruckBulletinCatalog.lookup(b,"HEX 22141 FMI 05"))
        assertNull(TruckBulletinCatalog.lookup(b,"HEX 22121 FMI 15"))
        assertNull(TruckBulletinCatalog.lookup(b,"HEX 221C7 FMI 07"))
        assertTrue(MiniFullRepairCatalog.bulletin(a,"HEX 2211F FMI 03")!!.checks.first().contains("0,04"))
        for(f in listOf(a,b)){
            assertEquals(TruckSystem.BODY,MiniModelWorkshopIndex.systemFor("bulletin:"+f.name))
            assertEquals("manufacturer_spn_fmi",TruckReferenceExport.bulletinFormat(f))
            assertFalse(MiniModelWorkshopIndex.modelLinked("IVECO","Stralis").contains("bulletin:"+f.name))
        }
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
