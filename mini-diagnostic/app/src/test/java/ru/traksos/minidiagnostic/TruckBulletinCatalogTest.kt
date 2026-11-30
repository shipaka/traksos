package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckBulletinCatalogTest {
    @Test fun entriesUniqueAndSourced() {
        val rows=TruckBulletinCatalog.entries
        assertEquals(9,rows.size)
        assertEquals(rows.size,rows.map { it.family to it.code }.distinct().size)
        assertTrue(rows.all { it.source.startsWith("https://static.nhtsa.gov/") })
    }
    @Test fun suffixRequired() {
        val c=TruckBulletinCatalog
        assertNotNull(c.lookup(BulletinFamily.VOLVO_US17_US20," p207f-00 "))
        assertNull(c.lookup(BulletinFamily.VOLVO_US17_US20,"P207F"))
        assertNull(c.lookup(BulletinFamily.VOLVO_US17_US20,"P207F-01"))
    }
    @Test fun controllerAndGenerationMustMatch() {
        val c=TruckBulletinCatalog
        assertNotNull(c.lookup(BulletinFamily.DETROIT_MCM_GHG17,"SPN 1231 FMI 9"))
        assertNull(c.lookup(BulletinFamily.DETROIT_CPC_GHG17,"SPN 1231 FMI 9"))
        assertNull(c.lookup(BulletinFamily.DETROIT_MCM_GHG17,"SPN 3216 FMI 3"))
    }
    @Test fun legacyCodeNotConvertedToSpn() {
        val c=TruckBulletinCatalog
        assertNotNull(c.lookup(BulletinFamily.VOLVO_ISHIFT_CD,"MID 130 PID 160 FMI 2"))
        assertNull(c.lookup(BulletinFamily.VOLVO_ISHIFT_CD,"SPN 160 FMI 2"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
