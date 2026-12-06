package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesWis2012ReferenceTest {
    @Test fun exactFamiliesAndExport(){
        val rows=MercedesWis2012Reference.entries
        assertEquals(389,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_WIS_TCM_2012,"0FF4F3"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_WIS_TCM_2012,"26F3EFF"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_WIS_CPC_2012,"0EF5E2"))
        assertNotNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_WIS_TCM_2012,"0EF5E2"))
        rows.forEach{row->
            assertNotNull(MiniFullRepairCatalog.bulletin(row.family,row.code))
            assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(row.family))
        }
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:MB_WIS_CPC_2012"))
    }
    @Test fun componentGuidanceIsScoped(){
        val tcm=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_TCM_2012,"09F5E3")!!
        assertTrue(tcm.measurements.any{it.contains("NTC")&&it.contains("3 контакта")})
        assertTrue(tcm.materials.any{it.url.endsWith("gf2619w3001h")})
        val pwm=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_TCM_2012,"0EF5E2")!!
        assertTrue(pwm.measurements.any{it.contains("PWM")})
        val cpc=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_WIS_CPC_2012,"570904")!!
        assertTrue(cpc.wiring!!.contains("A3.X3.52/52"))
        assertFalse(cpc.originalPageReviewed)
    }
}
