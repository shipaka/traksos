package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniUdsVolvoTest {
    private val group = MiniUdsVolvo.groups.single()

    @Test fun keepPhysicalF181OnlyAndNeverRetryTheConflictingAcmAddress() {
        assertEquals("Volvo", group.make)
        assertEquals("VOLVO_1F40", group.key)
        assertEquals(listOf("10", "11", "50", "51", "52"), group.targets.map { it.address })
        assertTrue(listOf("6/14", "500", "F181", "ACM").all { it in group.note })
        for (target in group.targets) {
            val path = Routes15.get("B" + target.address)
            assertEquals(path.tx, target.tx)
            assertEquals(path.rx, target.rx)
            assertEquals(path.open, target.opening)
            assertEquals(listOf(path.open, "*608_19_02_FF", "*607", "*203"), target.commands)
            assertFalse(target.tx in setOf("1F4011F2", "1F41FFF2"))
            assertFalse(target.opening.contains("18DA"))
        }
    }

    @Test fun onlyTruckCatalogueReceiversAndMarkCalculatedTransmitAddresses() {
        val rows = MiniProfileIndex.rows.filter {
            it.make == "Volvo" && it.state == "can" && it.pattern == "68_1_500_*" &&
                it.key.matches(Regex("1F40F2[0-9A-F]{2}"))
        }
        assertEquals(9, rows.size)
        assertEquals(rows.map { it.key }.distinct().sorted(), group.targets.map { it.rx })
        val calculated = group.targets.filter { "TX расчётный" in it.label }
        assertEquals(listOf("50", "51", "52"), calculated.map { it.address })
        assertTrue(calculated.all { Routes15.get("B" + it.address).source == "hypothesis" })
    }
}
