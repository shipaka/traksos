package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesGsTeachReferenceTest {
    @Test fun exactCodeAndFormat(){
        val gs=BulletinFamily.MB_LEGACY_GS
        val t=BulletinFamily.MB_GSII_TEACH_930_934
        assertEquals(108,TruckBulletinCatalog.count(gs))
        assertEquals(24,TruckBulletinCatalog.count(t))
        assertEquals(32,MercedesGsTeachReference.entries.size)
        assertEquals("manufacturer_display_code",TruckReferenceExport.bulletinFormat(t))
        assertNotNull(TruckBulletinCatalog.lookup(t,"GS 05"))
        assertNull(TruckBulletinCatalog.lookup(t,"05"))
        assertNull(TruckBulletinCatalog.lookup(gs,"GS 05"))
        assertNull(TruckBulletinCatalog.lookup(t,"GS 07"))
        assertTrue(MiniFullRepairCatalog.bulletin(t,"GS 19")!!.checks.any{it.contains("не начинать обучение")})
        assertTrue(MiniFullRepairCatalog.bulletin(gs,"5142")!!.location.contains("B3"))
        val row=TruckReferenceExport.rows().single{it.family=="bulletin:"+t.name&&it.code=="GS 25"}
        assertTrue(row.source.contains("manualslib.de"))
        assertNotNull(MiniRepairSnapshotBridge.forRow(row))
        assertNull(MiniRepairSnapshotBridge.forRow(row.copy(format="literal")))
        assertTrue(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros").contains("bulletin:"+t.name))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+t.name))
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Axor").contains("bulletin:"+t.name))
        // Same label and scope are insufficient: the stable namespace must also match.
        val known=MiniModelWorkshopIndex.bundled.single{it.key=="bulletin:"+t.name}
        val fake=known.copy(key="bulletin:UNRELATED")
        assertTrue(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros",listOf(fake)).isEmpty())
    }
    @Test fun everyStoredGsRecordStillHasExactRepair(){
        val gs=BulletinFamily.MB_LEGACY_GS
        TruckBulletinCatalog.entries.filter{it.family==gs}.forEach{
            assertEquals(it,TruckBulletinCatalog.lookup(gs,it.code))
            assertNotNull(MiniFullRepairCatalog.bulletin(gs,it.code))
        }
    }
}
