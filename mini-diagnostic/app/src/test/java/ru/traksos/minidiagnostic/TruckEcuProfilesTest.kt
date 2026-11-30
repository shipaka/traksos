package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckEcuProfilesTest {
    private val k=TruckEcuProfileKey(TruckConfiguration("Volvo","FH",2020,"TEST_GENERATION",TruckSystem.ENGINE),
        "TEST_PART","TEST_HW","TEST_SW","TEST_VCI","TEST_FW","TEST_CABLE",TruckProtocolFamily.J1939)
    @Test fun productionRegistryStartsEmpty() {
        assertEquals(TruckProfileStatus.NO_EXACT_EVIDENCE,TruckEcuProfiles().status(k))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun exactEvidenceDoesNotGeneralizeAcrossEcuAndAdapterVersions() {
        val registry=TruckEcuProfiles(listOf(TruckEcuEvidence(k,"SYNTHETIC_TEST")))
        assertEquals(TruckProfileStatus.REFERENCE_MATCH,registry.status(k))
        for(other in listOf(k.copy(ecuSoftware="OTHER"),k.copy(adapterFirmware="OTHER"),
            k.copy(cableId="OTHER"),k.copy(protocol=TruckProtocolFamily.UDS),
            k.copy(configuration=k.configuration.copy(year=2021)),
            k.copy(configuration=k.configuration.copy(system=TruckSystem.BRAKES)),
            k.copy(configuration=k.configuration.copy(generation="OTHER")))) {
            assertEquals(TruckProfileStatus.NO_EXACT_EVIDENCE,registry.status(other))
        }
    }
    @Test fun incompleteAndUnknownAreDistinct() {
        val r=TruckEcuProfiles()
        assertEquals(TruckProfileStatus.INCOMPLETE,r.status(k.copy(ecuHardware="")))
        assertEquals(TruckProfileStatus.INCOMPLETE,r.status(k.copy(protocol=TruckProtocolFamily.UNKNOWN)))
        assertEquals(TruckProfileStatus.INCOMPLETE,r.status(k.copy(configuration=k.configuration.copy(year=null))))
        assertEquals(TruckProfileStatus.NOT_IN_CATALOG,r.status(k.copy(configuration=k.configuration.copy(family="OTHER"))))
    }
    @Test(expected=IllegalArgumentException::class)
    fun duplicateEvidenceIsRejected() {
        TruckEcuProfiles(listOf(TruckEcuEvidence(k,"A"),TruckEcuEvidence(k,"B")))
    }
    @Test(expected=IllegalArgumentException::class)
    fun incompleteEvidenceIsRejected() {
        TruckEcuProfiles(listOf(TruckEcuEvidence(k.copy(adapterFirmware=""),"A")))
    }
}
