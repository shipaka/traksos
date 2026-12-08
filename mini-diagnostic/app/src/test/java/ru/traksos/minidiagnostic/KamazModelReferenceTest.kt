package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class KamazModelReferenceTest {
    @Test fun exactModelsAreUniqueAndAvailableInSelector(){
        val models=KamazModelReference.models
        assertEquals(66,models.size)
        assertEquals(models.size,models.distinct().size)
        val choices=TruckCatalog.candidates.single{it.maker=="КамАЗ"}.families
        assertEquals(KamazModelReference.choices,choices.take(KamazModelReference.choices.size))
        assertTrue(choices.size>KamazModelReference.choices.size)
        assertEquals(choices.size,choices.map{it.lowercase(java.util.Locale.ROOT)}.distinct().size)
        assertTrue(choices.containsAll(listOf("5320","5410","4310")))
        assertTrue(choices.containsAll(listOf("К3","К4","К5","4308","65115","5490","54901","Компас 9","Компас 12","54115","55111","65226")))
    }
    @Test fun namedBlocksAreNotTransportProfiles(){
        assertEquals(40,KamazModelReference.blockGroups.sumOf{it.second.size})
        assertTrue(KamazModelReference.documentedModelCandidates("54901").contains("ЦБУЭ 213.3867000"))
        assertTrue(KamazModelReference.documentedModelCandidates("Компас 9").contains("BCM"))
        assertTrue(KamazModelReference.documentedModelCandidates("4308").isEmpty())
        assertFalse(KamazModelReference.liveReadAllowed())
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
