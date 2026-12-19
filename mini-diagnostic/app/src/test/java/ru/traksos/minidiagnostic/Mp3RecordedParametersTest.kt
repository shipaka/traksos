package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class Mp3RecordedParametersTest {
    private val first = "TX 37902 *608_87_A8_F2_22_1D_01_FF_FF_FF_FF\nRX 38000 *98 29 1 0 0 255 255"
    private val second = "TX 39068 *608_87_A8_F2_22_1D_02_FF_FF_FF_FF\nRX 39100 *98 29 2 208 7 0 0"
    private val suspension = "TX 110486 *608_80_91_F2_03_22_1D_01\nRX 110608 *98 29 1 34 200 97 0 0 140"

    @Test fun overlappingWordsAndFrameOrder() {
        val text = first + "\n" + second
        val result = checkNotNull(Mp3RecordedParameters.analyze(text)).joinToString()
        assertTrue(result.contains("2000 / 0"))
        assertTrue(result.contains("совпадают"))
        assertEquals(text, Mp3RecordedParameters.read(text.byteInputStream()))
        assertNull(Mp3RecordedParameters.analyze(second + "\n" + first))
        assertNull(Mp3RecordedParameters.analyze(first + "\n" + suspension))
        assertNull(Mp3RecordedParameters.analyze(first.replace("29 1", "29 2")))
        assertNull(Mp3RecordedParameters.analyze(first.replace("FF_FF", "FF_00")))
        assertNull(Mp3RecordedParameters.analyze(suspension.replace("_03_", "_02_")))
        assertNull(Mp3RecordedParameters.analyze(suspension.replace("200", "256")))
    }

    @Test fun sameIdentifierAndDifferentEcu() {
        val next = suspension.replace("110486","110618").replace("110608","110736").replace("200","236")
        assertTrue(checkNotNull(Mp3RecordedParameters.analyze(suspension + "\n" + next))
            .contains("Изменились байты 2"))
        assertNotNull(Mp3RecordedParameters.analyze("TX 1 *608_83_89_F2_22_1D_01\nRX 2 *98 29 1 41 0 255 255"))
        assertNotNull(Mp3RecordedParameters.analyze("TX 1 *608_82_BA_F2_21_E2\nRX 2 *97 226" + " 0".repeat(32)))
        assertNull(Mp3RecordedParameters.analyze("TX 1 *608_83_89_F2_22_F1_86\nRX 2 *98 241 134" + " 0".repeat(16)))
    }
}
