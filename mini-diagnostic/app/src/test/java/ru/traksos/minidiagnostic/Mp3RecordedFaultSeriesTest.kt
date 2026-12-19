package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class Mp3RecordedFaultSeriesTest {
    private val first = "TX 1 *608_84_3D_F2_18_02_FF_FF\nRX 2 *88 3 108 30 101 105 30 229 104 32 37"
    private val detail = "TX 3 *608_83_3D_F2_17_6C_1E\nRX 4 *87 1 108 30 101 0 15 12 44 11 42"
    private val last = "TX 5 *608_84_3D_F2_18_02_FF_FF\nRX 6 *88 2 105 30 229 108 30 101"
    private fun review(vararg parts: String) = Mp3RecordedFaultSeries.analyze(parts.joinToString("\n"))

    @Test fun reorderAndRemoval() {
        val rows = checkNotNull(review(first, detail, last))
        assertTrue(rows.contains("Остались · 6C1E, 691E"))
        assertTrue(rows.contains("Только в первом · 6820"))
        assertTrue(rows.contains("Изменился байт состояния · нет"))
        assertTrue(rows.any { it.contains("совпадает") })
        assertTrue(checkNotNull(review(first, detail.replace("101", "37"))).any { it.contains("расхождение") })
    }

    @Test fun refuseWrongBlockOrEchoOrOrder() {
        assertNull(review(first, detail.replace("3D","BA")))
        assertNull(review(first, detail.replace("108","109")))
        assertNull(review(first, last.replace("3D","BA")))
        assertNull(review(first, last, detail))
        assertNull(review(first, detail.replace(" 42", " 256")))
        assertNull(review(first, detail, detail.replace("TX 3","TX 5").replace("RX 4","RX 6")))
    }

    @Test fun tentativeClockIsStrictAndRequiresMatchingStatus() {
        assertEquals("18.12 16:06", Mp3RecordedFaultSeries.possibleTime(listOf(12,72,16,6)))
        for (invalid in listOf(listOf(0,4,0,0), listOf(2,120,1,1), listOf(4,124,1,1),
                listOf(12,71,16,6), listOf(12,72,24,1), listOf(12,72,1,60)))
            assertNull(Mp3RecordedFaultSeries.possibleTime(invalid))
        assertTrue(checkNotNull(review(first,detail)).any { it.contains("11.12 11:42") })
        assertFalse(checkNotNull(review(first,detail.replace("101","37"))).any { it.contains("11.12") })
    }
}
