package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProfileConnectionsTest {
    private val rows = MiniProfileIndex.rows
    private val active = rows.filterNot { it.excluded }

    @Test fun fullCatalog() {
        assertEquals(640, rows.size)
        assertTrue(rows.all { it.connection.lines.all(String::isNotBlank) })
        assertEquals(37, rows.count { it.connection.method == "Исключено" })
        assertEquals(258, active.count { it.connection.requestId != null })
        assertEquals(267, active.count { it.connection.responseId != null })
        assertEquals(290, active.count { it.connection.mid != null })
        assertEquals(16, active.count { it.connection.method.contains("K3") })
        assertEquals(15, active.count { it.connection.check.contains("*608_17_FF_FF") })
        assertEquals(11, active.count { it.connection.check.startsWith("Только для сравнения") })
        for (v in active) {
            val c = v.connection
            if (v.opening.isNotBlank()) {
                assertEquals(v.opening.split('_')[3], c.requestId)
                assertEquals(v.opening.split('_')[4], c.responseId)
            }
            if (c.requestId != null) {
                val rx = requireNotNull(c.responseId)
                assertEquals(rx.take(4) + rx.takeLast(2) + rx.substring(4,6), c.requestId)
            }
            if (v.key.startsWith("1F40") || v.key.length > 8 || v.state == "conflict")
                assertNull(c.requestId)
            if (v.make == "Renault Trucks") assertFalse(c.check.contains("*668"))
            if (v.state != "match") assertFalse(c.check.contains("*608_17"))
        }
    }

    @Test fun searchPreservesEvidenceBoundaries() {
        assertTrue(MiniProfileIndex.find("Mercedes 18DA3DF1").any { it.key == "18DAF13D" })
        assertTrue(MiniProfileIndex.find("Volvo MID 150").any { it.key == "96" && it.state == "key" })
        assertNull(active.single { it.name == "9hdvolvo_inst_98_1" }.connection.mid)
        val sim2 = active.single { it.name == "8hdscaems_emd1_1" && it.sim == "2" }
        assertEquals("1CDA00FA", sim2.connection.requestId)
        assertTrue(sim2.opening.isEmpty())
        assertFalse(sim2.connection.check.contains("18DA00FA"))
        assertTrue(active.filter { it.state == "k3" }.all { it.pattern.split('_')[3] == it.key })
    }
}
