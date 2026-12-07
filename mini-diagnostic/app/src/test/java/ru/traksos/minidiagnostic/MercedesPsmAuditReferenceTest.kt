package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesPsmAuditReferenceTest {
    @Test fun exactCodeAndGeneration(){
        val old=BulletinFamily.MB_LEGACY_PSM
        val new=BulletinFamily.MB_WIS_PSM_BM963_964
        assertEquals(144,TruckBulletinCatalog.count(old))
        assertEquals(144,TruckBulletinCatalog.count(new))
        assertEquals(250,MercedesPsmAuditReference.entries.size)
        assertEquals("manufacturer_display_code",TruckReferenceExport.bulletinFormat(old))
        assertEquals("manufacturer_display_hex",TruckReferenceExport.bulletinFormat(new))
        assertNotNull(TruckBulletinCatalog.lookup(new,"00F2E4"))
        assertNull(TruckBulletinCatalog.lookup(new,"0F2E4"))
        assertNull(TruckBulletinCatalog.lookup(old,"00F2E4"))
        assertNull(TruckBulletinCatalog.lookup(new,"2722"))
        assertNull(TruckBulletinCatalog.lookup(old,"12722"))
        val feedback=MiniFullRepairCatalog.bulletin(old,"2722")!!
        assertTrue(feedback.wiring!!.contains("X4.18/16"))
        assertTrue(feedback.wiring!!.contains("X3.15/7"))
        assertTrue(MiniFullRepairCatalog.bulletin(old,"5080")!!.checks.any{it.contains("восстановить штатную защиту")})
        assertTrue(MiniFullRepairCatalog.bulletin(old,"6040")!!.checks.any{it.contains("DAS 05/2009")})
        assertTrue(MiniFullRepairCatalog.bulletin(new,"40F6E4")!!.wiring!!.contains("A22.X1.18/11"))
        assertTrue(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Arocs").contains("bulletin:"+new.name))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+new.name))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Atego 2").contains("bulletin:"+new.name))
        TruckBulletinCatalog.entries.filter{it.family in setOf(old,new)}.forEach{
            val card=MiniFullRepairCatalog.bulletin(it.family,it.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
            assertTrue(card.materials.any{it.url.contains("prd-xwis")})
        }
    }
}
