package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesWave3ReferenceTest {
    @Test fun rowsAreUniqueAndScoped(){
        val rows=MercedesWave3Reference.entries
        assertEquals(170,rows.size)
        assertEquals(rows.size,rows.distinctBy{it.family to it.code}.size)
        assertNotNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_MP4_CGW,"E1FEFF"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_MP4_MCM,"E1FEFF"))
        assertNotNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_NR,"6322"))
        rows.forEach{assertNotNull(MiniFullRepairCatalog.bulletin(it.family,it.code))}
    }
    @Test fun asamPinScope(){
        val pins=MercedesAsamReference.pins
        assertEquals(189,pins.size)
        assertEquals(pins.size,pins.distinctBy{it.connector to it.pin}.size)
        assertTrue(pins.all{it.pin in 1..it.cavities})
        assertFalse(MercedesAsamReference.candidate("Mercedes-Benz","Actros 4"))
        assertTrue(MercedesAsamReference.candidate("Mercedes-Benz","Actros 5"))
        assertTrue(pins.single{it.connector=="X10"&&it.pin==22}.purpose.contains("импульсное"))
    }
}
