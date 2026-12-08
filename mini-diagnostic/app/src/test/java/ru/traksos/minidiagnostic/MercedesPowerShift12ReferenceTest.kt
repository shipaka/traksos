package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesPowerShift12ReferenceTest {
    private val ref=MercedesPowerShift12Reference
    private val ge7=setOf("GE7")
    private val ge3=setOf("GE3")
    @Test fun explicitGenerationAndGearbox(){
        assertEquals(MercedesPowerShift12Reference.Generation.GE7,ref.identify(934,"715.370",ge7))
        assertEquals(MercedesPowerShift12Reference.Generation.GE3,ref.identify(932,"715.540",ge3))
        assertNull(ref.identify(932,"715.540",ge7))
        assertNull(ref.identify(963,"715.370",ge7))
        assertNull(ref.identify(934,"715.370",setOf("GE7","GE3")))
        assertNull(ref.identify(934,"715.370",setOf("GE7","GE2")))
        assertNull(ref.identify(934,"715.370",emptySet()))
        assertNull(ref.identify(934,null,ge7))
    }
    @Test fun sensorTypesDoNotLeakAcrossGenerations(){
        val b3=MiniFullRepairCatalog.mercedesPowerShift12(934,"715.350",ge7,"B3_GE7")!!
        assertTrue(b3.measurements.any{it.contains("12 В")})
        assertNull(MiniFullRepairCatalog.mercedesPowerShift12(934,"715.350",ge3,"B3_GE7"))
        assertNull(MiniFullRepairCatalog.mercedesPowerShift12(934,"715.370",ge7,"B3_350"))
        assertNotNull(MiniFullRepairCatalog.mercedesPowerShift12(934,"715.350",ge7,"B3_350"))
        assertNotNull(MiniFullRepairCatalog.mercedesPowerShift12(934,"715.380",ge7,"B3_370_380"))
        assertNull(MiniFullRepairCatalog.mercedesPowerShift12(934,"715.350",ge3,"B181_GE7"))
        assertNotNull(MiniFullRepairCatalog.mercedesPowerShift12(934,"715.350",ge3,"DIRECTION_GE3"))
    }
    @Test fun fleetAndLearningStaySeparate(){
        val fleet=ref.available(934,"715.350",setOf("GE8"))
        assertEquals(listOf("FLEET_SWITCH"),fleet.map{it.id})
        assertNull(ref.repair(934,"715.350",setOf("GE8"),"B3_GE7"))
        assertNotNull(ref.repair(934,"715.350",ge7,"FLEET_RETROFIT"))
        assertTrue(ref.repair(934,"715.350",ge7,"LEARN")!!.checks.any{it.contains("не сохраниться")})
    }
    @Test fun allCardsUniqueAndSourced(){
        assertEquals(24,ref.cards.size)
        assertEquals(24,ref.cards.map{it.id}.distinct().size)
        for(c in ref.cards){
            assertTrue(c.sources.isNotEmpty())
            assertTrue(c.sources.all{it.url.startsWith("https://")})
        }
        assertEquals(7,ref.cards.flatMap{it.sources}.filter{it.imageReviewed}.map{it.url}.distinct().size)
        assertTrue(ref.repair(934,"715.350",ge7,"CLUTCH_MEASURE_GE7")!!.measurements.isEmpty())
        assertFalse(ref.repair(934,"715.350",ge7,"B3_350")!!.originalPageReviewed)
    }
}
