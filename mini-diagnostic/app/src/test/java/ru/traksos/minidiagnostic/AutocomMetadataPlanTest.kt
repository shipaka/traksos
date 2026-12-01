package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class AutocomMetadataPlanTest {
    private val baseline=AutocomBenchCapture.review("TX *20A\nRX *CDP+\nTX *200\nRX *123\nTX *201\nRX *456",BenchCaptureTransport.USB)
    @Test fun onlyIdentityInShortMode(){
        assertEquals(listOf(BenchMetaKey.DEVICE),AutocomMetadataPlan.keys(true))
        assertEquals(4,AutocomMetadataPlan.keys(false).size)
    }
    @Test fun conflictingSerialStops(){
        assertTrue(AutocomMetadataPlan.conflicts(baseline,BenchMetaObservation(BenchMetaKey.SERIAL,"124",null)))
        assertFalse(AutocomMetadataPlan.conflicts(baseline,BenchMetaObservation(BenchMetaKey.SERIAL,"123",0)))
    }
    @Test fun voltageNotIdentity(){
        assertFalse(AutocomMetadataPlan.conflicts(baseline,BenchMetaObservation(BenchMetaKey.VOLTAGE,"2400",0)))
    }
    @Test fun noBaselineNotProof(){
        assertFalse(AutocomMetadataPlan.conflicts(null,BenchMetaObservation(BenchMetaKey.DEVICE,"CDP+",null)))
    }
}
