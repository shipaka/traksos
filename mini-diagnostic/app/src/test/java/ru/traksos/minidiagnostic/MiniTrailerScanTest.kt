package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniTrailerScanTest {
    @Test fun progressCannotCompleteWithoutReport() {
        val scan = MiniTrailerScan.idle<String>().start()
        val progress = scan.advance(scan.generation, 100)
        assertTrue(progress.running)
        assertEquals(95, progress.progress)
        assertNull(progress.report)
        assertEquals(progress, progress.advance(scan.generation, 20))
        val finished = progress.finish(scan.generation, "report")
        assertFalse(finished.running)
        assertEquals(100, finished.progress)
        assertEquals("report", finished.report)
    }

    @Test fun cancelAndRestartRejectStaleCallbacks() {
        val first = MiniTrailerScan.idle<String>().start()
        val cancelled = first.cancel()
        val next = cancelled.start()
        assertFalse(cancelled.running)
        assertEquals(0, cancelled.progress)
        assertNull(cancelled.report)
        assertEquals(next, next.advance(first.generation, 90))
        assertEquals(next, next.finish(first.generation, "old"))
        assertEquals("new", next.finish(next.generation, "new").report)
    }

    @Test fun finishedReportSurvivesHelpButNotNewScanOrSelection() {
        val scan = MiniTrailerScan.idle<String>().start()
        assertEquals(scan, scan.start())
        val finished = scan.finish(scan.generation, "saved")
        assertEquals(finished, finished.cancel())
        assertNull(finished.start().report)
        assertNull(finished.reset().report)
        assertEquals(0, finished.reset().progress)
    }
}
