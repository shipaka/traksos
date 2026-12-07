package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesEarlyCpcReferenceTest {
    private val ref=MercedesEarlyCpcReference
    @Test fun hardwareScopeIsNotInterchangeable(){
        assertEquals("CPC_2005",ref.identify(listOf(18,18,21,18),setOf("ZX1"))?.id)
        assertEquals("FR",ref.identify(listOf(18,18,15,18),emptySet())?.id)
        assertNull(ref.identify(listOf(18,18,21,18),emptySet()))
        assertNull(ref.identify(listOf(18,18,15,18),setOf("ZX1")))
        assertNull(ref.identify(listOf(18,18,21),setOf("ZX1")))
        assertEquals(6,ref.diagrams.size)
        assertEquals(24,ref.diagrams.flatMap{it.documents}.distinct().size)
    }
    @Test fun chargingCodesRemainSeparate(){
        assertEquals(8,ref.charging.size)
        assertEquals(8,ref.charging.map{it.ecu to it.code}.distinct().size)
        assertNull(ref.chargingCard(null,"CPC","1125"))
        assertNull(ref.chargingCard("NEW_AXOR_RUN_TRAINING","MR","1125"))
        assertTrue(ref.chargingCard("NEW_AXOR_RUN_TRAINING","CPC","1125")!!.check.contains("X4.18/3 и X4/13"))
        assertNotNull(ref.chargingCard("NEW_AXOR_RUN_TRAINING","INS","1942"))
    }
    @Test fun actualLegacyFrCardWarnsAboutCpc(){
        val card=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_FR,"1125")!!
        assertTrue(card.checks.any{it.contains("X4/3")&&it.contains("X4/13")})
        assertTrue(card.checks.any{it.contains("21 контакт")})
        assertTrue(card.materials.any{it.url.contains("04-01-3-Electrical")})
        assertFalse(card.originalPageReviewed)
        val mr=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"0308")!!
        assertFalse(mr.materials.any{it.url.contains("04-01-3-Electrical")})
    }
}
