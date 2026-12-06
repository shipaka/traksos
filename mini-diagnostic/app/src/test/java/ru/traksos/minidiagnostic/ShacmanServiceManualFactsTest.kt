package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanServiceManualFactsTest {
    @Test fun modelAndSystemScopesArePreserved(){
        val m=ShacmanServiceManualFacts
        assertEquals(5,m.groups.size)
        assertEquals(30,m.groups.sumOf{it.facts.size})
        assertEquals(setOf("wp10-four-valve","x6000-wp13"),m.available("Shacman","X6000",TruckSystem.ENGINE).map{it.id}.toSet())
        assertEquals(listOf("wp10-four-valve"),m.available("Shacman","F3000",TruckSystem.ENGINE).map{it.id})
        assertTrue(m.available("Shacman","F3000",TruckSystem.TRANSMISSION).isEmpty())
        assertTrue(m.available("Volvo","X6000",TruckSystem.ENGINE).isEmpty())
        assertEquals(listOf("x6000-voith"),m.available("Shacman","X6000",TruckSystem.RETARDER).map{it.id})
    }
    @Test fun conflictIsNotResolvedByGuessing(){
        val m=ShacmanServiceManualFacts
        val engine=m.groups.single{it.id=="x6000-wp13"}
        val conflict=engine.facts.single{it.label.contains("противоречие")}
        assertTrue(conflict.value.contains("23 л"))
        assertTrue(conflict.value.contains("35–41 л"))
        assertTrue(conflict.value.contains("Не использовать"))
        assertTrue(conflict.source.endsWith("#page=526"))
        assertTrue(m.groups.flatMap{it.facts}.all{it.source.startsWith("https://")})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
