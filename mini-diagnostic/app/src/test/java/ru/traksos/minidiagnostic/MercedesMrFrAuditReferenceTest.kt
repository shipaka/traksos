package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesMrFrAuditReferenceTest {
    @Test fun exactSecondaryKeysAndScope(){
        val mr=BulletinFamily.MB_LEGACY_MR
        val fr=BulletinFamily.MB_LEGACY_FR
        assertEquals(309,TruckBulletinCatalog.count(mr))
        assertEquals(124,TruckBulletinCatalog.count(fr))
        assertEquals(93,MercedesMrFrAuditReference.entries.size)
        assertEquals(93,MercedesMrFrAuditReference.entries.distinctBy{it.family to it.code}.size)
        assertNull(TruckBulletinCatalog.lookup(mr,"1872"))
        assertNull(TruckBulletinCatalog.lookup(fr,"0118"))
        assertNull(TruckBulletinCatalog.lookup(fr,"313"))
        assertTrue(TruckBulletinCatalog.lookup(mr,"1015")!!.description.contains("обрыв"))
        assertTrue(MiniFullRepairCatalog.bulletin(mr,"2712")!!.checks.any{it.contains("два исполнения")})
        assertTrue(MiniFullRepairCatalog.bulletin(mr,"6994")!!.checks.any{it.contains("Не отключать")})
        assertTrue(MiniFullRepairCatalog.bulletin(mr,"7112")!!.checks.any{it.contains("самопроизвольное")})
        assertTrue(MiniFullRepairCatalog.bulletin(mr,"4806")!!.checks.any{it.contains("не подавать питание")})
        assertTrue(MiniFullRepairCatalog.bulletin(fr,"3130")!!.wiring!!.contains("X3.15/13"))
        assertTrue(MiniFullRepairCatalog.bulletin(fr,"5351")!!.wiring!!.contains("X4.18/7, X4.18/8"))
        assertTrue(MiniFullRepairCatalog.bulletin(fr,"5753")!!.checks.any{it.contains("D+")})
        assertTrue(MiniFullRepairCatalog.bulletin(fr,"1323")!!.checks.any{it.contains("Не замыкать")})
        assertTrue(MiniFullRepairCatalog.bulletin(fr,"4643")!!.measurements.any{it.contains("Два канала")})
        TruckBulletinCatalog.entries.filter{it.family==mr||it.family==fr}.forEach{
            val card=MiniFullRepairCatalog.bulletin(it.family,it.code)!!
            assertFalse(card.originalPageReviewed)
            assertTrue(card.checks.isNotEmpty())
            assertNotNull(card.wiring)
        }
    }
}
