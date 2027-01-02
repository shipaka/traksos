package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAddressMercedesTest {
    private fun keys(model: String, year: Int?) = MiniAddressMercedes.keys(model, year)

    @Test fun exactBadgeNeverMatchesAPrefixOrAnOlderFamily() {
        for (model in listOf("", "18", "184", "18400", "1840 K", "Actros", "Actros 1840",
            "1844LS", "2546 LS", "U400", "U500", "963", "eActros", "963-0-B", "2551L")) {
            assertTrue(model, keys(model, null).isEmpty())
        }
        assertTrue(keys("1840", 2012).isEmpty())
        assertTrue(keys("1840", 2025).isEmpty())
        assertEquals(setOf("MB_60"), keys(" 1848ls ", 2012))
        assertEquals(setOf("MB_61"), keys("2551 L", 2023))
    }

    @Test fun overlappingGenerationsRequireDistinctChoices() {
        assertEquals(setOf("MB_60", "MB_63", "MB_64"), keys("1840", 2018))
        assertEquals(setOf("MB_60", "MB_61", "MB_63", "MB_64", "MB_65"), keys("1840", 2019))
        assertEquals(setOf("MB_61", "MB_65"), keys("1840", 2020))
        assertEquals(setOf("MB_65"), keys("1840", 2024))
        assertEquals(setOf("MB_60", "MB_61", "MB_63"), keys("2435", null))
        assertEquals(setOf("MB_64", "MB_65"), keys("4148", null))
        for (model in listOf("1846", "2546")) {
            assertTrue(keys(model, 2016).isEmpty())
            assertEquals(setOf("MB_60", "MB_63", "MB_64"), keys(model, 2017))
        }
        assertEquals(setOf("MB_60"), keys("1846LS", 2019))
        assertTrue(keys("1846LS", 2020).isEmpty())
    }

    @Test fun limitedTypeApprovalsAndAtegoChangeover() {
        assertTrue(keys("818", 2013).isEmpty())
        assertEquals(setOf("MB_67", "MB_68"), keys("818", 2021))
        assertEquals(setOf("MB_68"), keys("1524", 2024))
        assertEquals(setOf("MB_67"), keys("967PKX2", 2019))
        assertTrue(keys("967PKX2", 2020).isEmpty())
        for (model in listOf("963-0-A", "963-4-A")) {
            assertTrue(keys(model, 2022).isEmpty())
            assertEquals(setOf("MB_61"), keys(model, 2023))
        }
        assertTrue(MiniAddressMercedes.condition("MB_61").contains("eActros"))
        assertTrue(MiniAddressMercedes.condition("MB_67").contains("967"))
        assertTrue(MiniAddressMercedes.condition("UNKNOWN").isEmpty())
    }

    @Test fun everyBadgeResolvesOnlyToCanonicalMercedesGroups() {
        val registry = MiniTruckRegistry.observed.single { it.maker == "Mercedes-Benz" }.families
        val supported = registry.filter { keys(it, null).isNotEmpty() }
        assertEquals(45, supported.size)
        assertEquals(setOf("MB_64"), keys("3553", 2019))
        assertTrue(keys("3553", 2018).isEmpty() && keys("3553", 2020).isEmpty())
        val groups = MiniUdsMercedes.groups.associateBy { it.key }
        for (model in supported) {
            val candidates = keys(model, null)
            assertEquals(model, candidates, (1990..2026).flatMap { keys(model, it) }.toSet())
            for (key in candidates) {
                assertTrue(key, groups.getValue(key).targets.isNotEmpty())
                assertTrue(key, MiniAddressMercedes.condition(key).isNotBlank())
            }
        }
    }
}
