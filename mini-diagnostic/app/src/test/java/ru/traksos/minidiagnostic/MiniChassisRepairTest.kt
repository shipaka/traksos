package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniChassisRepairTest {
    @Test fun exactExistingKeysHaveDedicatedCards() {
        val expected = mapOf(TruckVendorFamily.WABCO_MBSP to 7,
            TruckVendorFamily.WABCO_OPTIRIDE_12V to 3, TruckVendorFamily.MAN_KNORR_EBS5 to 8)
        for ((family,count) in expected) {
            val rows=TruckVendorDtcCatalog.entries.filter { it.family==family && MiniChassisRepair.lookup(it)!=null }
            assertEquals(count, rows.size)
            for(row in rows) {
                val card=MiniChassisRepair.lookup(row)!!
                assertEquals(card,MiniFullRepairCatalog.truck(row.family,row.spn,row.fmi,row.sid))
                assertTrue(card.checks.size>=4)
                assertFalse(card.materials.isEmpty())
            }
        }
    }
    @Test fun scopeAndEvidenceDoNotLeak() {
        val row=TruckVendorDtcCatalog.lookup(TruckVendorFamily.WABCO_OPTIRIDE_12V,274430,2,254)!!
        val card=MiniChassisRepair.lookup(row)!!
        assertTrue(card.originalPageReviewed)
        assertTrue(card.scope.contains("12 В"))
        assertTrue(card.measurements.any{it.contains("9–16")})
        assertNull(MiniChassisRepair.lookup(row.copy(sid=null)))
        assertNull(MiniChassisRepair.lookup(row.copy(fmi=3)))
        assertNull(MiniChassisRepair.lookup(row.copy(description="fabricated")))
        val k=MiniFullRepairCatalog.truck(TruckVendorFamily.MAN_KNORR_EBS5,932,5)!!
        assertFalse(k.originalPageReviewed)
        assertTrue(k.measurements.isEmpty())
        assertNull(k.wiring)
        assertTrue(k.checks.any{it.contains("от массы")})
        val old=MiniFullRepairCatalog.truck(TruckVendorFamily.WABCO_MBSP,789,3)!!
        assertTrue(old.measurements.any{it.contains("900–2000")})
    }
}
