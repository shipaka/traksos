package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesMcmWisReferenceTest {
    @Test fun reviewedKeysAndSafety() {
        val added=MercedesMcmWisReference.entries
        assertEquals(226,added.size)
        val all=TruckBulletinCatalog.entries.filter{it.family==BulletinFamily.MB_MP4_MCM}
        assertEquals(274,all.size)
        assertEquals(all.size,all.distinctBy{it.code}.size)
        assertTrue(all.all{it.source.contains("kaufmann.cl")})
        assertTrue(TruckBulletinCatalog.lookup(BulletinFamily.MB_MP4_MCM,"35040E")!!.description.contains("утечки"))
        val oil=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_MP4_MCM,"640001")!!
        assertTrue(oil.checks.any{it.contains("остановить двигатель")})
        val injector=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_MP4_MCM,"8B0207")!!
        assertTrue(injector.checks.any{it.contains("Common Rail")})
        assertFalse(injector.originalPageReviewed)
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_MR,"7C0202"))
        assertTrue(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Arocs").contains("bulletin:MB_MP4_MCM"))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:MB_MP4_MCM"))
    }
}
