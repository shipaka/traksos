package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesBsNrAuditReferenceTest {
    @Test fun exactSourceAndScope(){
        val g=BulletinFamily.MB_LEGACY_BS
        val a=BulletinFamily.MB_BS_ATEGO2_REFERENCE
        val nr=BulletinFamily.MB_LEGACY_NR
        assertEquals(43,MercedesBsNrAuditReference.entries.count{it.family==g})
        assertEquals(134,MercedesBsNrAuditReference.entries.count{it.family==a})
        assertEquals(171,TruckBulletinCatalog.count(g))
        assertEquals(93,TruckBulletinCatalog.count(nr))
        val b=MiniFullRepairCatalog.bulletin(g,"7604")!!
        val v=MiniFullRepairCatalog.bulletin(a,"7604")!!
        assertTrue(b.wiring!!.contains("X2.15/10"))
        assertTrue(v.wiring!!.contains("Y23/4"))
        assertFalse(v.wiring!!.contains("X2.15/10"))
        assertNull(TruckBulletinCatalog.lookup(g,"8620"))
        assertNotNull(TruckBulletinCatalog.lookup(a,"8620"))
        assertNull(TruckBulletinCatalog.lookup(a,"08620"))
        assertTrue(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Atego 2").contains("bulletin:"+a.name))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 4").contains("bulletin:"+a.name))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Axor").contains("bulletin:"+a.name))
        assertEquals("manufacturer_display_code",TruckReferenceExport.bulletinFormat(a))
        assertTrue(MiniFullRepairCatalog.bulletin(g,"8193")!!.checks.any{it.contains("остывания")})
        assertTrue(MiniFullRepairCatalog.bulletin(nr,"6023")!!.checks.any{it.contains("WR")})
        assertFalse(MiniFullRepairCatalog.bulletin(nr,"5041")!!.measurements.any{it.contains("120 Ом")})
        assertTrue(MiniFullRepairCatalog.bulletin(nr,"4043")!!.measurements.any{it.contains("120 Ом")})
        TruckBulletinCatalog.entries.filter{it.family in setOf(g,a,nr)}.forEach{
            val card=MiniFullRepairCatalog.bulletin(it.family,it.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
            assertTrue(card.materials.any{it.url.contains("prd-xwis")})
        }
    }
}
