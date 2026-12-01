package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckClaimEvidenceTest {
    private val name = byteArrayOf(1,2,0x20,0,0,0,0,0x80.toByte())
    @Test fun singleClaimDoesNotProveIdentity() {
        val tracker = TruckClaimEvidence()
        tracker.accept(0x18EEFF00,name)
        tracker.accept(0x18EEFF00,name)
        assertTrue(tracker.lines(0).any { it.contains("одна наблюдаемая заявка") })
        assertTrue(tracker.lines(0).any { it.contains("код производителя 1") })
        assertTrue(tracker.lines(3).any { it.contains("не наблюдалась") })
    }
    @Test fun movedAndConflictingClaimsRemainAmbiguous() {
        val tracker = TruckClaimEvidence()
        tracker.accept(0x18EEFF00,name)
        tracker.accept(0x18EEFF03,name)
        assertTrue(tracker.lines(0).single().contains("конфликт"))
        assertTrue(tracker.lines(3).single().contains("конфликт"))
        val other = TruckClaimEvidence()
        other.accept(0x18EEFF00,name)
        other.accept(0x18EEFF00,name.copyOf().apply { this[0]=2 })
        assertTrue(other.lines(0).single().contains("конфликт"))
    }
    @Test fun cannotClaimAndInvalidClaimAreNotIdentity() {
        val tracker = TruckClaimEvidence()
        tracker.accept(0x18EEFF00,name)
        tracker.accept(0x18EEFFFE,name)
        assertTrue(tracker.lines(0).single().contains("конфликт"))
        assertTrue(tracker.globalLines().single().contains("Cannot Claim"))
        tracker.accept(0x18EEFF03,ByteArray(8))
        assertTrue(tracker.lines(3).single().contains("конфликт"))
    }
    @Test fun captureIncludesObservedNameButNotVerifiedModel() {
        val input = """0 18EEFF00 01 02 20 00 00 00 00 80
1 18FECA00 00 FF 9D 00 03 01 FF FF"""
        val r = TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,input)
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertTrue(r.details.any { it.contains("код производителя 1") })
        assertTrue(r.details.any { it.contains("модель ЭБУ не подтверждена") })
        assertTrue(r.details.any { it.contains("SPN 157") })
    }
}
