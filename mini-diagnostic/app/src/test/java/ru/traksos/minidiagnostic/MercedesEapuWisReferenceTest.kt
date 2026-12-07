package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesEapuWisReferenceTest {
    @Test fun suppliersNeverShareCodeMeaning(){
        val h=BulletinFamily.MB_WIS_EAPU_HALDEX_2020
        val k=BulletinFamily.MB_WIS_EAPU_KNORR_2020
        val rows=MercedesEapuWisReference.entries
        assertEquals(164,rows.size)
        assertEquals(76,rows.count{it.family==h})
        assertEquals(88,rows.count{it.family==k})
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertTrue(TruckBulletinCatalog.lookup(h,"2FF3E5")!!.description.contains("регенерации"))
        assertTrue(TruckBulletinCatalog.lookup(k,"2FF3E5")!!.description.contains("Клемма 30"))
        assertNull(TruckBulletinCatalog.lookup(k,"50F3E3"))
        assertNull(TruckBulletinCatalog.lookup(h,"3CF3E3"))
        assertTrue(MiniFullRepairCatalog.bulletin(h,"51F3E0")!!.checks.any{it.contains("остановить автомобиль")})
        rows.forEach{assertNotNull(MiniFullRepairCatalog.bulletin(it.family,it.code))}
        assertFalse(MiniModelWorkshopIndex.modelLinked("Mercedes-Benz","Actros 5").contains("bulletin:"+k.name))
    }
}
