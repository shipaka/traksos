package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniTruckConnectionCatalogTest {
    @Test fun everyPickerModelAppearsOnce() {
        val expected = TruckCatalog.candidates.flatMap { truck ->
            truck.families.map { truck.maker to it }
        }
        val actual = MiniTruckConnectionCatalog.entries.map { it.make to it.model }
        assertEquals(expected, actual)
        assertEquals(actual.distinct(), actual)
        assertTrue(MiniTruckConnectionCatalog.entries.any { !it.hasSources })
    }

    @Test fun sourcesStayWithTheExactModelAndConfiguration() {
        val sitrak = requireNotNull(MiniTruckConnectionCatalog.find("SITRAK", "C7H Nano+TFT"))
        assertTrue(sitrak.evidence.any { it.finding.contains("H11=KC/L12=KD") })
        val x6000 = requireNotNull(MiniTruckConnectionCatalog.find("Shacman", "X6000"))
        assertTrue(x6000.connections.any { c -> c.buses.any { it.bitrateKbps == 500 } })
        assertFalse(x6000.evidence.any { it.make == "SITRAK" })
        val xg = requireNotNull(MiniTruckConnectionCatalog.find("DAF", "XG"))
        assertFalse(xg.connections.any { it.id == "daf-cf-xf-a100" })
    }

    @Test fun searchKeepsUnmappedModelsAndSourcesDontInventSpeed() {
        val model = MiniTruckConnectionCatalog.search("sitrak nano+TFT").single()
        assertEquals("C7H Nano+TFT", model.model)
        val bus = KwpVehicleRouteReference.Bus(KwpVehicleRouteReference.BusKind.CAN, "6", "14", "D-CAN")
        assertTrue(MiniTruckConnectionCatalog.describe(bus).contains("скорость не указана"))
        assertTrue(MiniTruckConnectionCatalog.search("never a truck model").isEmpty())
    }
}
