package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniPilotWorkshopResearchTest {
    @Test fun optionsAreMakeScopedAndEcuBrowserCanSeeAll() {
        assertEquals(listOf(PilotWorkshopSource.HINO_R5), PilotWorkshopSource.options("Hino", TruckSystem.ENGINE))
        assertEquals(listOf(PilotWorkshopSource.ISUZU_R5, PilotWorkshopSource.ISUZU_R6), PilotWorkshopSource.options("ISUZU", TruckSystem.ENGINE))
        assertEquals(listOf(PilotWorkshopSource.SHACMAN_R29), PilotWorkshopSource.options("Shacman", TruckSystem.BODY))
        assertTrue(PilotWorkshopSource.options("Volvo", TruckSystem.UNKNOWN).isEmpty())
        assertTrue(PilotWorkshopSource.options("Hino", TruckSystem.BRAKES).isEmpty())
        assertEquals(4, PilotWorkshopSource.options(null, TruckSystem.UNKNOWN).size)
    }
    @Test fun emptySearchBrowsesButNeverCrossesSourceGroup() {
        val a = PilotWorkshopCard("X6000", "scope", "F1", listOf("Прикуриватель"), "https://example.com")
        val b = a.copy(group = "X5000", details = listOf("другая цепь"))
        assertEquals(listOf(a), MiniPilotWorkshopResearch.matching(listOf(a,b), "X6000", ""))
        assertEquals(listOf(a), MiniPilotWorkshopResearch.matching(listOf(a,b), "X6000", "прикур"))
        assertTrue(MiniPilotWorkshopResearch.matching(listOf(a,b), "X6000", "другая").isEmpty())
    }
    @Test fun boundedPageDoesNotDuplicateRows() {
        val cards = (1..25).map { PilotWorkshopCard("g", "s", "$it", emptyList(), "https://example.com") }
        assertEquals(cards, (0..2).flatMap { MiniPilotWorkshopResearch.page(cards,it) })
        assertTrue(MiniPilotWorkshopResearch.page(cards,-1).isEmpty())
        assertTrue(MiniPilotWorkshopResearch.page(cards,Int.MAX_VALUE).isEmpty())
    }
}
