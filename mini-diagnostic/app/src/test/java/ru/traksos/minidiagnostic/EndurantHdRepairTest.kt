package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class EndurantHdRepairTest {
    private val hd=TruckVendorFamily.EATON_ENDURANT_HD
    private val groups=setOf(168,444,639,1231,629,628,127,177,37,33,4219,4220,5941,5942)
    @Test fun allExistingExactKeysInReviewedGroupsReceiveScopedCards(){
        val rows=EndurantHdReference.entries.filter{it.spn in groups}
        assertEquals(155,rows.size)
        assertEquals(rows.size,rows.map{it.spn to it.fmi}.distinct().size)
        for(row in rows){
            val card=MiniRepairCatalog.truck(hd,row.spn,row.fmi,row.sid)
            assertNotNull(row.description,card)
            assertTrue(card!!.scope.contains("Endurant HD"))
            assertTrue(card.materials.single().url.contains("TRTS0950"))
            assertFalse(card.originalPageReviewed)
            assertEquals(card,MiniFullRepairCatalog.truck(hd,row.spn,row.fmi,row.sid))
        }
    }
    @Test fun noCrossFamilyOrInventedKey(){
        assertNull(EndurantHdRepair.lookup(TruckVendorDtcCatalog.lookup(TruckVendorFamily.EATON_ENDURANT_XD,168,0,null)!!))
        assertNull(MiniRepairCatalog.truck(hd,168,31))
        assertNull(MiniRepairCatalog.truck(hd,168,0,1))
        assertNull(EndurantHdRepair.lookup(TruckVendorDtcCatalog.lookup(hd,3651,2,null)!!))
        assertNotNull(MiniRepairCatalog.truck(hd,3651,2))
    }
    @Test fun conditionsAndNetworksAreNotInterchangeable(){
        assertTrue(MiniRepairCatalog.truck(hd,168,0)!!.measurements.single().contains("16,5"))
        assertTrue(MiniRepairCatalog.truck(hd,168,1)!!.measurements.single().contains("8 В"))
        assertTrue(MiniRepairCatalog.truck(hd,639,9)!!.wiring!!.contains("J1939 A"))
        assertTrue(MiniRepairCatalog.truck(hd,1231,9)!!.wiring!!.contains("J1939 B"))
        assertTrue(MiniRepairCatalog.truck(hd,37,6)!!.measurements.single().contains("4,75"))
        assertTrue(MiniRepairCatalog.truck(hd,37,1)!!.measurements.isEmpty())
        assertNotEquals(MiniRepairCatalog.truck(hd,4219,6)!!.location,MiniRepairCatalog.truck(hd,4220,6)!!.location)
    }
}
