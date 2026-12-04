package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomFailureGuideTest {
    private fun bytes(s: String) = s.toByteArray(Charsets.US_ASCII)

    @Test fun timeoutDoesNotDiagnoseEcu() {
        val lines = AutocomFailureGuide.lines("TIMEOUT")
        assertTrue(lines.first().contains("адаптера"))
        assertTrue(lines.last().contains("не определяет исправность ЭБУ"))
    }

    @Test fun fragmentedExactString() {
        val lines = AutocomFailureGuide.lines("UNEXPECTED_REPLY", listOf(bytes("*Wrong "), bytes("cable!\r")), true)
        assertTrue(lines.any { it.contains("Сообщение о кабеле") })
        assertTrue(lines.any { it.contains("причина не подтверждена") })
    }

    @Test fun malformedOrMultipleStringsNotInterpreted() {
        for (s in listOf("*Wrong cable!", "*Wrong cable!\r*0\r", "*Wrong cable!\r\r", "*Wrong cable!\u0000\r", "*wrong cable!\r", "*" + "x".repeat(65) + "\r")) {
            assertEquals(2, AutocomFailureGuide.lines("UNEXPECTED_REPLY", listOf(bytes(s)), true).size)
        }
    }

    @Test fun truncatedOrUnrelatedFailureNotInterpreted() {
        val chunks = listOf(bytes("*Unsupported voltage\r"))
        assertEquals(2, AutocomFailureGuide.lines("UNEXPECTED_REPLY", chunks, false).size)
        assertEquals(2, AutocomFailureGuide.lines("TIMEOUT", chunks, true).size)
        assertEquals(2, AutocomFailureGuide.lines("UNEXPECTED_REPLY", listOf(byteArrayOf(), chunks[0]), true).size)
    }

    @Test fun allDocumentedStringsHaveSpecificHint() {
        for (s in listOf("*Wrong cable!", "*Unsupported voltage", "*No answer to init!", "*No response to ECU init", "*No respons to 5baud!", "*KW1 & KW2 error", "*Timeout waiting for KW1&KW2", "*Keep alive message error", "*ArbId error")) {
            assertEquals(4, AutocomFailureGuide.lines("UNEXPECTED_REPLY", listOf(bytes(s+"\r")), true).size)
        }
    }

    @Test fun unknownFailureDoesNotLeakInput() {
        val lines = AutocomFailureGuide.lines("PRIVATE_VALUE")
        assertFalse(lines.joinToString().contains("PRIVATE_VALUE"))
    }
}
