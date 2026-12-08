package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesLegacySensorWorkshopTest {
    private val ref=MercedesLegacySensorWorkshop
    @Test fun sensorsRemainScoped() {
        assertEquals(13,ref.entries.size)
        assertEquals(13,ref.entries.map { it.edition to it.id }.distinct().size)
        assertEquals(6,ref.applicable(934,"541.926",null,emptySet()).size)
        assertEquals(6,ref.applicable(934,"542.926",null,emptySet()).size)
        assertTrue(ref.applicable(933,"542.926",null,emptySet()).isEmpty())
        assertEquals(6,ref.applicable(940,"457.926","944.890",emptySet()).size)
        assertEquals(listOf("B110"),ref.applicable(940,"457.926",null,emptySet()).map { it.id })
        assertEquals(7,ref.applicable(940,"457.926","944.890",setOf("MZ4")).size)
        assertFalse(ref.applicable(942,"457.926","944.890",setOf("MZ4")).any { it.id=="B104" })
        assertTrue(ref.applicable(963,"471.926",null,emptySet()).isEmpty())
    }
    @Test fun symptomCardsAreComponentGated() {
        assertEquals(9,ref.symptomCards.size)
        assertEquals(7,ref.cardsFor(934,"541.926",null,emptySet()).size)
        assertEquals(9,ref.cardsFor(940,"457.926","944.890",setOf("MZ4")).size)
        assertEquals(2,ref.cardsFor(940,"457.926",null,emptySet()).size)
        assertTrue(ref.cardsFor(963,"471.926",null,emptySet()).isEmpty())
        assertTrue(ref.entries.all { it.material.url.startsWith("https://") })
    }
    @Test fun fallbackOnlyForListedLightMediumMr() {
        assertEquals(8,ref.fallbackCards("970","904.926","972.899").size)
        assertEquals(8,ref.fallbackCards("950","926.926","940.899").size)
        assertEquals(8,ref.fallbackCards("375.123","904.926","375.830").size)
        assertTrue(ref.fallbackCards("950","904.926","940.899").isEmpty())
        assertTrue(ref.fallbackCards("970","904.926","972.890").isEmpty())
        assertTrue(ref.fallbackCards("934","541.926",null).isEmpty())
        assertTrue(ref.fallbackCards("940","457.926","944.890").isEmpty())
        assertTrue(ref.fallbackCards("963","471.926",null).isEmpty())
    }
}
