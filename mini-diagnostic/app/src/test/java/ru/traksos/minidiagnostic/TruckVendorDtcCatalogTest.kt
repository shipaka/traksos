package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckVendorDtcCatalogTest {
    @Test fun exactKeysAreUniqueAndSourced() {
        val rows=TruckVendorDtcCatalog.entries
        assertEquals(26,rows.size)
        assertEquals(rows.size,rows.map { listOf(it.family,it.spn,it.fmi,it.sid) }.distinct().size)
        assertTrue(rows.all { it.family.source.startsWith("https://") })
    }
    @Test fun familyIsMandatoryAndNoFallback() {
        val c=TruckVendorDtcCatalog
        assertNotNull(c.lookup(TruckVendorFamily.WABCO_MBSP,789,3,null))
        assertNull(c.lookup(TruckVendorFamily.MAN_KNORR_EBS5,789,3,null))
        assertNull(c.lookup(TruckVendorFamily.WABCO_MBSP,789,2,null))
    }
    @Test fun ecasRequiresOriginalSid() {
        val c=TruckVendorDtcCatalog
        assertNotNull(c.lookup(TruckVendorFamily.WABCO_OPTIRIDE_12V,274430,2,254))
        assertNull(c.lookup(TruckVendorFamily.WABCO_OPTIRIDE_12V,274430,2,null))
        assertNull(c.lookup(TruckVendorFamily.WABCO_OPTIRIDE_12V,274430,2,253))
    }
    @Test fun vendorFmiDoesNotOverwriteGenericReference() {
        val hit=TruckVendorDtcCatalog.lookup(TruckVendorFamily.MAN_KNORR_EBS5,932,10,null)
        assertTrue(hit!!.description.contains("обрыв"))
        assertNotEquals("Обрыв",TruckStandardReference.j1939Fmi(10))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
