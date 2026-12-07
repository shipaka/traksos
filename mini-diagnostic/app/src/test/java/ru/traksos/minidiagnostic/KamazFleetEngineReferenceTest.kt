package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class KamazFleetEngineReferenceTest {
    @Test fun exactModelReferencesRemainCandidates(){
        assertEquals(14,KamazFleetEngineReference.entries.size)
        assertTrue(KamazFleetEngineReference.entries.all{it.model in KamazModelReference.models && it.source.startsWith("https://")})
        assertEquals(setOf("Cummins ISF3.8S5154","КАМАЗ 590.11-150"),KamazFleetEngineReference.forModel("Компас 9").map{it.engine}.toSet())
        assertTrue(KamazFleetEngineReference.forModel("К5").isEmpty())
        assertFalse(KamazModelReference.liveReadAllowed())
    }
    @Test fun sensorValuesAreNotUniversalScannerPercentages(){
        assertTrue(KamazSensorReference.scope.contains("P_702_V141"))
        assertTrue(KamazSensorReference.scope.contains("противоречие"))
        assertTrue(KamazSensorReference.values.any{it.contains("770–950")})
        assertTrue(KamazSensorReference.values.any{it.contains("НЕ процент")})
    }
}
