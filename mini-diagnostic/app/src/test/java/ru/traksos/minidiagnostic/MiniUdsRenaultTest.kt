package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniUdsRenaultTest {
    private val group = MiniUdsRenault.groups.single{it.key=="RENAULT_T_EURO_VI"}

    @Test fun dSeriesUsesOnlyTheDedicatedAcmProfile(){
        val entry=MiniProfileIndex.rows.single{it.name=="9hdrenault_acm_dseries_1"}
        assertEquals("D series",entry.model)
        assertEquals("68_1_500_*",entry.pattern)
        val d=MiniUdsAuto.plans.getValue(MiniUdsRenault.D_ACM)
        val step=d.primary.single() as MiniDriverStep.Uds
        assertEquals(entry.key,step.target.rx)
        assertEquals("18DA11F2",step.target.tx)
        assertEquals("*608_19_02_FF",step.target.commands[1])
        assertTrue("A174" in d.requirement && "X43" in d.requirement && "7018" !in d.requirement)
        val t=MiniUdsAuto.plans.getValue(group.key)
        assertFalse(d.copy(primary=t.primary).current())
        assertNull(d.onlyBlock(t.blocks().first()))
    }

    @Test fun onlyFullRenaultTruckKeysAndOneRequestPerAddress() {
        val rows = MiniProfileIndex.rows.filter {
            it.make == "Renault Trucks" && it.model != "D series" && it.state == "can" &&
                it.pattern == "68_1_500_*" && it.key.matches(Regex("18DAF2[0-9A-F]{2}"))
        }
        assertEquals(34, rows.size)
        assertEquals(29, group.targets.size)
        assertEquals(rows.map { it.key }.distinct().sorted(), group.targets.map { it.rx })
        assertEquals("8hdrenault_acm_eu6_1", rows.single { it.key == "18DAF211" }.name)
        assertEquals(3, rows.count { it.key == "18DAF210" })
        assertTrue(group.targets.none { it.address in setOf("25", "82") })
    }

    @Test fun physicalAddressesUseF2AndF191OnTheDiagnosticConnector() {
        assertEquals("Renault Trucks", group.make)
        assertEquals("RENAULT_T_EURO_VI", group.key)
        assertTrue(listOf("X43", "6/14", "7018", "7019", "500", "F191").all { it in group.note })
        for (target in group.targets) {
            val tx = "18DA" + target.address + "F2"
            val rx = "18DAF2" + target.address
            assertEquals(tx, target.tx)
            assertEquals(rx, target.rx)
            assertEquals("*668_1_500_${tx}_${rx}_000_${tx}_02_3E_00_00_00_00_00_00_050_22_F1_91#", target.opening)
            assertEquals(listOf(target.opening, "*608_19_02_FF", "*607", "*203"), target.commands)
        }
    }
}
