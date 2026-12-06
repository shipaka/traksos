package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProcessExitReportTest {
    @Test fun distinguishesCrashAnrAndSystemStops() {
        assertEquals("CRASH", MiniProcessExitReport.reasonName(4))
        assertEquals("CRASH_NATIVE", MiniProcessExitReport.reasonName(5))
        assertEquals("ANR", MiniProcessExitReport.reasonName(6))
        assertEquals("LOW_MEMORY", MiniProcessExitReport.reasonName(3))
        assertEquals("PERMISSION_CHANGE", MiniProcessExitReport.reasonName(8))
        assertEquals("USER_REQUESTED", MiniProcessExitReport.reasonName(10))
        assertEquals("PACKAGE_UPDATED", MiniProcessExitReport.reasonName(16))
        assertEquals("UNRECOGNIZED", MiniProcessExitReport.reasonName(999))
    }

    @Test fun exportIsBoundedNewestFirstAndNumeric() {
        val rows = (1L..40L).map { MiniProcessExitRow(it, 4, 0, 100) } +
            MiniProcessExitRow(-1, 999, 0, 100)
        val lines = MiniProcessExitReport.render(rows).lineSequence().filter { it.firstOrNull()?.isDigit() == true }.toList()
        assertEquals(32, lines.size)
        assertEquals("40,4,CRASH,0,100", lines.first())
        assertEquals("9,4,CRASH,0,100", lines.last())
    }

    @Test fun absentHistoryIsNotAHealthClaim() {
        val report = MiniProcessExitReport.render(emptyList())
        assertTrue(report.contains("NO_RECORDS_RETAINED"))
        assertTrue(report.contains("not proof of no crash"))
    }
}
