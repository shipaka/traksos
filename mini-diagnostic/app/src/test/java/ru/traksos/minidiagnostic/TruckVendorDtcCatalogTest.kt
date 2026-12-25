package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckVendorDtcCatalogTest {
    @Test fun exactKeysAreUniqueAndSourced() {
        val rows=TruckVendorDtcCatalog.entries
        assertEquals(2079,rows.size) // 2073 existing + six exact B6.7 injector aliases.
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
    @Test fun bendixPreservesAmbiguityAndDocumentedWheelAsymmetry() {
        val c=TruckVendorDtcCatalog
        val family=TruckVendorFamily.BENDIX_EC80_ABS_ATC
        assertEquals(125,c.entries.count { it.family==family })
        assertTrue(c.lookup(family,789,2,null)!!.description.contains("2-3"))
        assertTrue(c.lookup(family,794,14,null)!!.description.contains("15-2"))
        assertNull(c.lookup(family,794,9,null))
        assertNull(c.lookup(family,793,13,null))
        assertTrue(c.lookup(family,639,2,null)!!.description.contains("11-16"))
        assertTrue(c.lookup(family,2622,3,null)!!.description.contains("12-31"))
        assertNull(c.lookup(family,789,2,23))
        assertNull(c.lookup(TruckVendorFamily.WABCO_MBSP,789,2,null))
    }
    @Test fun engineBulletinsAreScoped() {
        val c=TruckVendorDtcCatalog
        assertEquals(5,c.entries.count { it.family==TruckVendorFamily.VOLVO_MACK_EGR_NA })
        assertTrue(c.lookup(TruckVendorFamily.VOLVO_MACK_EGR_NA,412,5,null)!!.description.contains("P040A"))
        assertNull(c.lookup(TruckVendorFamily.VOLVO_MACK_EGR_NA,412,4,null))
        assertEquals(2,c.entries.count { it.family==TruckVendorFamily.DETROIT_GHG14_THROTTLE })
        assertNotNull(c.lookup(TruckVendorFamily.DETROIT_GHG14_THROTTLE,91,10,null))
        assertNull(c.lookup(TruckVendorFamily.VOLVO_MACK_EGR_NA,91,10,null))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun fullerIsSeparateFromUltrashift() {
        val c=TruckVendorDtcCatalog
        val f=TruckVendorFamily.EATON_FULLER_ADVANTAGE
        assertEquals(122,c.entries.count { it.family==f })
        assertTrue(c.lookup(f,639,12,null)!!.description.startsWith("FC 74:"))
        assertNotNull(c.lookup(f,629,12,null))
        assertNull(c.lookup(f,629,1,null)) // no faults found
        assertNull(c.lookup(f,770,7,null)) // splitter is not in this edition's index
        assertNull(c.lookup(f,5052,3,null)) // Gen2 only, no generic profile
        assertNull(c.lookup(f,639,12,231))
    }
    @Test fun endurantIndexKeepsExactMembership() {
        val c=TruckVendorDtcCatalog
        val f=TruckVendorFamily.EATON_ENDURANT_HD
        val rows=c.entries.filter { it.family==f }
        assertEquals(763,rows.size)
        assertEquals(126,rows.map { it.description.substringBefore(":") }.distinct().size)
        assertTrue(c.lookup(f,33,20,null)!!.description.startsWith("FC 250:"))
        assertNull(c.lookup(f,33,31,null)) // index omits FMI 31; separate chapter review pending
        assertTrue(c.lookup(f,629,21,null)!!.description.startsWith("FC 200:"))
        assertNull(c.lookup(f,629,2,null))
        assertTrue(c.lookup(f,5399,19,null)!!.description.startsWith("FC 990:"))
        assertNull(c.lookup(f,5399,18,null))
        assertNull(c.lookup(f,5399,19,254))
        assertNull(c.lookup(TruckVendorFamily.EATON_ULTRASHIFT_PLUS,5399,19,null))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun cumminsBulletinScopeAndFcArePreserved() {
        val c=TruckVendorDtcCatalog
        val cool=TruckVendorFamily.CUMMINS_ISX_PROSTAR_COOLANT
        val afi=TruckVendorFamily.CUMMINS_ISX15_CM2350_AFI
        val ecm=TruckVendorFamily.CUMMINS_ISX15_2013_ECM
        assertEquals(3,c.entries.count { it.family==cool })
        assertEquals(3,c.entries.count { it.family==afi })
        assertEquals(11,c.entries.count { it.family==ecm })
        assertTrue(c.lookup(cool,111,1,null)!!.description.startsWith("FC 197:"))
        assertTrue(c.lookup(afi,5298,18,null)!!.description.startsWith("FC 1691:"))
        assertTrue(c.lookup(ecm,5742,9,null)!!.description.startsWith("FC 4151:"))
        assertNull(c.lookup(afi,111,1,null))
        assertNull(c.lookup(ecm,5742,3,null))
        assertNull(c.lookup(ecm,4151,9,null))
        assertNull(c.lookup(ecm,5742,9,254))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun endurantXdIsSeparateFromHd() {
        val c=TruckVendorDtcCatalog
        val xd=TruckVendorFamily.EATON_ENDURANT_XD
        val hd=TruckVendorFamily.EATON_ENDURANT_HD
        val rows=c.entries.filter { it.family==xd }
        assertEquals(877,rows.size)
        assertEquals(143,rows.map { it.description.substringBefore(":") }.distinct().size)
        assertNotNull(c.lookup(xd,33,31,null))
        assertNull(c.lookup(hd,33,31,null))
        assertNull(c.lookup(xd,33,18,null))
        assertNotNull(c.lookup(xd,4218,20,null))
        assertNull(c.lookup(xd,4218,31,null))
        assertNotNull(c.lookup(xd,629,31,null))
        assertNull(c.lookup(xd,629,12,null))
        assertNull(c.lookup(xd,629,31,254))
        assertTrue(c.lookup(xd,5052,7,null)!!.description.startsWith("FC 949:"))
        assertTrue(c.lookup(xd,5052,14,null)!!.description.startsWith("FC 949:"))
        assertTrue(c.lookup(xd,5052,0,null)!!.description.startsWith("FC 345:"))
        assertNull(c.lookup(xd,5052,3,null))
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
