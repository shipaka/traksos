package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesCabWisReferenceTest {
    @Test fun exactCodeAndPage(){
        val rows=MercedesCabWisReference.entries
        assertEquals(485,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertEquals(32,rows.count{it.family==BulletinFamily.MB_WIS_ICUC_BM963_964})
        assertEquals(35,rows.count{it.family==BulletinFamily.MB_WIS_MSF_BM963_964})
        assertEquals(42,rows.count{it.family==BulletinFamily.MB_WIS_DCMD_BM963_964})
        assertEquals(40,rows.count{it.family==BulletinFamily.MB_WIS_RDF_BM963_964})
        assertEquals(38,rows.count{it.family==BulletinFamily.MB_WIS_HVAC_BM963_964})
        assertEquals(298,rows.count{it.family==BulletinFamily.MB_WIS_SCA_BM963_964})
        rows.forEach{
            assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(it.family))
            val card=MiniFullRepairCatalog.bulletin(it.family,it.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
        }
        val door=BulletinFamily.MB_WIS_DCMD_BM963_964
        for(code in listOf("70F0E5","71F0E2","72F0E2","73F0E2","74F0E2","75F0E2","78F0E2")){
            val row=rows.single{it.family==door && it.code==code}
            assertTrue(row.source.endsWith("#page=78"))
            val repair=MiniFullRepairCatalog.bulletin(door,code)!!
            assertTrue(repair.checks.any{it.contains("A28") && it.contains("LIN 9")})
            assertTrue(repair.wiring!!.contains("LIN 9"))
            assertFalse(repair.originalPageReviewed)
        }
        val sca=BulletinFamily.MB_WIS_SCA_BM963_964
        assertTrue(MiniFullRepairCatalog.bulletin(door,"51F0E3")!!.wiring!!.contains("A16.X2.32/16 — M9.X1.5/5"))
        assertTrue(MiniFullRepairCatalog.bulletin(door,"52F0E4")!!.wiring!!.contains("A16.X2.32/32 — M9.X1.5/3"))
        assertTrue(MiniFullRepairCatalog.bulletin(door,"53F0E3")!!.wiring!!.contains("A16.X2.32/15 — M9.X1.5/4"))
        assertTrue(MiniFullRepairCatalog.bulletin(sca,"5BF1E3")!!.wiring!!.contains("A7.X8.15/12"))
        assertNull(TruckBulletinCatalog.lookup(sca,"03F2F5"))
        assertTrue(MiniFullRepairCatalog.bulletin(sca,"C0F2E3")!!.wiring!!.contains("X102.15/7"))
        assertTrue(MiniFullRepairCatalog.bulletin(sca,"78F2F3")!!.checks.any{it.contains("IBS")})
        assertTrue(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_RDF_BM963_964,"04FBE2")!!.measurements.any{it.contains("±15 %")})
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+sca.name))
    }
}
