package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSppJournalOutcomeTest {
    @Test fun failedOpenIsNotVoluntaryCancellation() {
        for (reason in listOf("LINK_LOST","BLUETOOTH_UNAVAILABLE","SERVICE_STOPPED","FAILED"))
            assertEquals("FAILED",MiniSppJournalOutcome.stop(false,reason))
    }
    @Test fun explicitCancellationBeforeOpenRemainsCancellation() {
        for (reason in listOf("CANCELLED","USER_DISCONNECTED","REPLACED","TASK_REMOVED"))
            assertEquals("CANCELLED",MiniSppJournalOutcome.stop(false,reason))
    }
    @Test fun retainedConnectionPreservesActualTerminalReason() {
        for (reason in listOf("LINK_LOST","SERVICE_STOPPED","USER_DISCONNECTED","JOURNAL_EXPORT"))
            assertEquals(reason,MiniSppJournalOutcome.stop(true,reason))
    }
}
