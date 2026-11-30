package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckBulletinCatalogTest {
    @Test fun entriesUniqueAndSourced() {
        val rows=TruckBulletinCatalog.entries
        assertEquals(28,rows.size)
        assertEquals(rows.size,rows.map { it.family to it.code }.distinct().size)
        assertTrue(rows.filter { it.family!=BulletinFamily.SCANIA_EMS_S6 && it.family!=BulletinFamily.KAMAZ_EDC7_BLINK }.all { it.source.startsWith("https://static.nhtsa.gov/") })
        assertEquals(8,rows.count { it.family==BulletinFamily.SCANIA_EMS_S6 })
    }
    @Test fun scaniaOldCodesDoNotConvertAcrossFormats() {
        val c=TruckBulletinCatalog
        assertNotNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"4102"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"83"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"SPN 4102 FMI 0"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"4103"))
        assertNull(c.lookup(BulletinFamily.VOLVO_ISHIFT_CD,"4102"))
    }
    @Test fun oemIndexDoesNotClaimVehicleCoverage() {
        assertEquals(6,TruckOemSourceIndex.entries.size)
        assertTrue(TruckOemSourceIndex.entries.all { r -> TruckCatalog.candidates.any { it.maker==r.maker } })
        assertNull(TruckOemSourceIndex.find("КамАЗ"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun kamazBlinkCodesPreserveSeparatorsAndAmbiguity() {
        val c=TruckBulletinCatalog
        assertEquals(11,c.entries.count { it.family==BulletinFamily.KAMAZ_EDC7_BLINK })
        assertTrue(c.lookup(BulletinFamily.KAMAZ_EDC7_BLINK,"2-2-1")!!.description.contains("двух"))
        assertNull(c.lookup(BulletinFamily.KAMAZ_EDC7_BLINK,"221"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"2-2-1"))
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
