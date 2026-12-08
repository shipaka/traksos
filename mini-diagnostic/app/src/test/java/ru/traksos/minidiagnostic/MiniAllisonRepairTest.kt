package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAllisonRepairTest {
    @Test fun allExistingAllisonCodesHaveScopedRepairCards() {
        val rows=CumminsAllisonReference.bulletinEntries.filter{it.family==BulletinFamily.ALLISON_3000_4000_GEN5_6}
        assertEquals(153,rows.size)
        assertEquals(153,rows.map{it.code}.toSet().size)
        for(row in rows) {
            val card=MiniAllisonRepair.lookup(row)
            assertNotNull(row.code,card)
            assertEquals(card,MiniFullRepairCatalog.bulletin(row.family,row.code))
            assertTrue(card!!.checks.size>=4)
            assertTrue(card.measurements.isEmpty())
            assertNull(card.wiring)
            assertFalse(card.originalPageReviewed)
            assertTrue(card.materials.isNotEmpty())
            assertTrue(card.location.contains(row.description))
        }
    }
    @Test fun exactScopeAndDifferentSymptoms() {
        val family=BulletinFamily.ALLISON_3000_4000_GEN5_6
        val row=TruckBulletinCatalog.lookup(family,"P0960")!!
        assertNull(MiniAllisonRepair.lookup(row.copy(code="PFFFF")))
        assertNull(MiniAllisonRepair.lookup(row.copy(description="fabricated")))
        assertNull(MiniAllisonRepair.lookup(row.copy(family=BulletinFamily.CUMMINS_J1939_IK1200101)))
        val power=MiniFullRepairCatalog.bulletin(family,"P0882")!!
        val speed=MiniFullRepairCatalog.bulletin(family,"P0722")!!
        val tsc=MiniFullRepairCatalog.bulletin(family,"U1401")!!
        assertTrue(power.location.contains("Питание TCM"))
        assertTrue(speed.location.contains("выходного вала"))
        assertTrue(tsc.checks.any{it.contains("не доказывает умышленное")})
        assertNotEquals(power.checks,speed.checks)
        assertNull(MiniFullRepairCatalog.bulletin(family,"PFFFF"))
    }
}
