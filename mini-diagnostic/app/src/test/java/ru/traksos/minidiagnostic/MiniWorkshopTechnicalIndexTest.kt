package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniWorkshopTechnicalIndexTest {
    private val row=TruckReferenceExportRow("bulletin:MB_LEGACY_GS","display_reference","01","Датчик","https://example.com","Test scope")
    private val partial=row.copy(format="display_component_only")
    private val repair=MiniRepairReference("Test scope","Разъём A",
        listOf("Проверить цепь"),listOf("Измерить напряжение"),
        "Провод 1234",emptyList())
    @Test fun allSectionsReuseExistingFacts(){
        assertEquals(listOf("Разъём A"),MiniWorkshopTechnicalIndex.facts(repair,MiniTechnicalSection.LOCATION))
        assertEquals(listOf("Проверить цепь"),MiniWorkshopTechnicalIndex.facts(repair,MiniTechnicalSection.CHECKS))
        assertEquals(listOf("Измерить напряжение"),MiniWorkshopTechnicalIndex.facts(repair,MiniTechnicalSection.MEASUREMENTS))
        assertEquals(listOf("Провод 1234"),MiniWorkshopTechnicalIndex.facts(repair,MiniTechnicalSection.WIRING))
    }
    @Test fun blankSearchAndWireNumberDoNotRequireFaultCode(){
        val entries=MiniWorkshopTechnicalIndex.build(listOf(row,partial),MiniTechnicalSection.WIRING){repair}
        assertEquals(1,entries.size)
        assertEquals(entries,MiniWorkshopTechnicalIndex.search(entries,""))
        assertEquals(entries,MiniWorkshopTechnicalIndex.search(entries,"провод 1234"))
        assertEquals(entries,MiniWorkshopTechnicalIndex.search(entries,"датчик 1234"))
        assertTrue(MiniWorkshopTechnicalIndex.search(entries,"9999").isEmpty())
    }
    @Test fun noInferredInformationForMissingOrPartialRows(){
        assertTrue(MiniWorkshopTechnicalIndex.build(listOf(row),MiniTechnicalSection.WIRING){repair.copy(wiring=null)}.isEmpty())
        assertTrue(MiniWorkshopTechnicalIndex.build(listOf(row),MiniTechnicalSection.WIRING){null}.isEmpty())
        assertTrue(MiniWorkshopTechnicalIndex.build(listOf(partial),MiniTechnicalSection.WIRING){error("Partial record must not resolve")}.isEmpty())
    }
}
