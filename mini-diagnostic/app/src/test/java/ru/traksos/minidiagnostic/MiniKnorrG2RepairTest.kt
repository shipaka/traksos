package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniKnorrG2RepairTest {
    @Test fun exactExamplesAreAvailableWithoutPromotingCandidates() {
        val edition=DisplayReferenceEdition.KNORR_G2_EXAMPLE
        val keys=KnorrG2ExampleReference.exportKeys()
        assertEquals(2,keys.size)
        for(key in keys){
            val card=MiniKnorrG2Repair.lookup(edition,key)!!
            assertEquals(card,MiniFullRepairCatalog.display(edition,key))
            assertTrue(card.originalPageReviewed)
            assertTrue(card.measurements.any{it.contains("1,8 км/ч")})
            assertTrue(card.wiring!!.contains("K022848"))
            assertTrue(card.wiring!!.contains("Z005860"))
        }
        assertNull(MiniKnorrG2Repair.lookup(edition,"001300"))
        assertNull(MiniKnorrG2Repair.lookup(DisplayReferenceEdition.KNORR_TEBS4,"001200"))
    }
    @Test fun allProvisionalKeysStayOutsideExactRepair() {
        val groups=listOf(DisplayReferenceEdition.KNORR_G2_TD2077 to KnorrG2Td2077Reference.exportKeys(),
            DisplayReferenceEdition.KNORR_G22_PRESSURE to KnorrG22PressureReference.exportKeys())
        assertEquals(104,groups[0].second.size)
        assertEquals(3,groups[1].second.size)
        for((edition,keys) in groups) for(key in keys){
            val card=MiniKnorrG2Repair.provisionalReview(edition,key)!!
            assertTrue(card.scope.startsWith("ТОЛЬКО РЕЦЕНЗИРОВАНИЕ"))
            assertFalse(card.originalPageReviewed)
            assertNull(MiniFullRepairCatalog.display(edition,key))
            assertNull(MiniKnorrG2Repair.lookup(edition,key))
            assertFalse(DisplayReferenceLookup.find(edition,key)!!.exactPair)
        }
        assertNull(MiniKnorrG2Repair.provisionalReview(DisplayReferenceEdition.KNORR_G2_EXAMPLE,"001200"))
        assertNull(MiniKnorrG2Repair.provisionalReview(DisplayReferenceEdition.KNORR_G2_TD2077,"FFFFFF"))
        val bulletin=MiniKnorrG2Repair.provisionalReview(DisplayReferenceEdition.KNORR_G22_PRESSURE,"00F300")!!
        assertTrue(bulletin.measurements.any{it.contains("730.58")})
        assertTrue(bulletin.checks.any{it.contains("только группу кодов")})
        assertNull(bulletin.wiring)
    }
}
