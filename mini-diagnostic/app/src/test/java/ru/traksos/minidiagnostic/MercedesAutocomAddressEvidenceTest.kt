package ru.traksos.minidiagnostic

import org.junit.Test

class MercedesAutocomAddressEvidenceTest {
    private val evidence = MercedesAutocomAddressEvidence

    @Test fun exactInternalTableHasUniqueAddresses() {
        check(evidence.documented.size == 19)
        check(evidence.documented.map { it.module }.distinct().size == 19)
        check(evidence.documented.map { it.address }.distinct().size == 19)
        check(evidence.documented.all {
            it.strength == MercedesAutocomAddressEvidence.Strength.AUTOCOM_INTERNAL_REFERENCE
        })
    }

    @Test fun fieldTargetsAreDistinguishedByEvidence() {
        check(evidence.documentedByAddress(0xA4)?.module == "BS")
        check(evidence.documentedByAddress(0xBA)?.module == "GM")
        check(evidence.documentedByAddress(0x02)?.module == "FR")
        check(evidence.documentedByAddress(0xA8) == null)
        check(evidence.observedOnly.single().module == "MR")
        check(evidence.observedOnly.single().address == 0xA8)
    }

    @Test fun evidenceCannotEnableLiveRouting() {
        check(!evidence.transportVerified)
        check(!evidence.routeVerified)
        check(!evidence.liveUse)
    }
}
