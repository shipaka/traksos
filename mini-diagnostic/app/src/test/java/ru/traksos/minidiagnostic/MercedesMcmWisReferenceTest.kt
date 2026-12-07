package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesMcmWisReferenceTest {
    @Test fun reviewedKeysAndSafety() {
        val added=MercedesMcmWisReference.entries
        assertEquals(357,added.size)
        val all=TruckBulletinCatalog.entries.filter{it.family==BulletinFamily.MB_MP4_MCM}
        assertEquals(405,all.size)
        assertEquals(all.size,all.distinctBy{it.code}.size)
        assertTrue(all.all{it.source.contains("kaufmann.cl")})
        assertTrue(TruckBulletinCatalog.lookup(BulletinFamily.MB_MP4_MCM,"35040E")!!.description.contains("утечки"))
        val oil=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_MP4_MCM,"640001")!!
        assertTrue(oil.checks.any{it.contains("остановить двигатель")})
        val injector=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_MP4_MCM,"8B0207")!!
        assertTrue(injector.checks.any{it.contains("Common Rail")})
        assertFalse(injector.originalPageReviewed)
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_MR,"7C0202"))
        val f=BulletinFamily.MB_MP4_MCM
        assertNull(TruckBulletinCatalog.lookup(f,"8E020A"))
        assertNull(TruckBulletinCatalog.lookup(f,"A21003"))
        assertNull(TruckBulletinCatalog.lookup(f,"6C0004"))
        assertTrue(TruckBulletinCatalog.lookup(f,"D3020E")!!.source.endsWith("#page=24"))
        assertTrue(TruckBulletinCatalog.lookup(f,"F20B0A")!!.source.endsWith("#page=25"))
        assertTrue(TruckBulletinCatalog.lookup(f,"980D04")!!.description.contains("повтор текста"))
        assertTrue(TruckBulletinCatalog.lookup(f,"9D0004")!!.description.contains("КЗ на плюс"))
        assertTrue(MiniFullRepairCatalog.bulletin(f,"B70D04")!!.measurements.any{it.contains("3 В")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"B50D04")!!.measurements.any{it.contains("5 В")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"AE0003")!!.checks.any{it.contains("032691")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"D3020E")!!.measurements.any{it.contains("Активный Hall")})
        assertTrue(MiniFullRepairCatalog.bulletin(f,"A40003")!!.checks.any{it.contains("не снимать датчик рампы")})
        assertTrue(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Arocs").contains("bulletin:MB_MP4_MCM"))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:MB_MP4_MCM"))
    }
}
