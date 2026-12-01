package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckVendorDtcCatalogTest {
    @Test fun exactKeysAreUniqueAndSourced() {
        val rows=TruckVendorDtcCatalog.entries
        assertEquals(162,rows.size)
        assertEquals(rows.size,rows.map { listOf(it.family,it.spn,it.fmi,it.sid) }.distinct().size)
        assertTrue(rows.all { it.family.source.startsWith("https://") })
    }
    @Test fun familyIsMandatoryAndNoFallback() {
        val c=TruckVendorDtcCatalog
        assertNotNull(c.lookup(TruckVendorFamily.WABCO_MBSP,789,3,null))
        assertNull(c.lookup(TruckVendorFamily.MAN_KNORR_EBS5,789,3,null))
        assertNull(c.lookup(TruckVendorFamily.WABCO_MBSP,789,2,null))
    }
    @Test fun eatonUsesExactSpnFmiAndExplicitFamily() {
        val c=TruckVendorDtcCatalog
        val family=TruckVendorFamily.EATON_ULTRASHIFT_PLUS
        assertEquals(136,c.entries.count { it.family==family })
        assertTrue(c.lookup(family,773,5,null)!!.description.startsWith("FC 63:"))
        assertTrue(c.lookup(family,629,12,null)!!.description.startsWith("FC 11:"))
        assertTrue(c.lookup(family,520216,31,null)!!.description.startsWith("FC 23:"))
        assertNull(c.lookup(family,773,3,null))
        assertNull(c.lookup(family,629,1,null)) // FC25 is explicitly no faults found
        assertNull(c.lookup(family,5052,3,null)) // Gen2-specific entries not generalized
        assertNull(c.lookup(family,773,5,40)) // J1939 key, not J1587 SID
        assertNull(c.lookup(TruckVendorFamily.WABCO_MBSP,773,5,null))
        assertFalse(TruckCatalog.liveReadAllowed())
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
