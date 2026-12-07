package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesWorkshopBrowseTest {
    @Test fun sectionsRespectMakeAndSystem() {
        assertTrue(MercedesWorkshopSection.options("MAN",TruckSystem.UNKNOWN).isEmpty())
        assertEquals(listOf(MercedesWorkshopSection.ECAS),MercedesWorkshopSection.options("Mercedes-Benz",TruckSystem.SUSPENSION))
        assertEquals(8,MercedesWorkshopSection.options(null,TruckSystem.UNKNOWN).size)
    }
    @Test fun ecasRequiresExactPartAndKeepsDiagramsSeparate() {
        val r=MercedesEcasComponentReference
        assertEquals(7,MercedesWorkshopBrowse.cards(MercedesWorkshopSection.ECAS).size)
        assertEquals(7,MercedesWorkshopBrowse.cards(MercedesWorkshopSection.ECAS,"446055").size)
        for(d in r.diagrams){
            val rows=MercedesWorkshopBrowse.cards(MercedesWorkshopSection.ECAS,d.parts.first()).filter{it.group.startsWith(d.id+" · ")}
            assertEquals(d.pins.size,rows.size)
            assertTrue(rows.all{it.source==d.source})
            assertEquals(rows.size,rows.map{it.title}.distinct().size)
        }
    }
    @Test fun pldPreservesSerialBoundariesAndRejectsOtherEngines() {
        assertTrue(MercedesWorkshopBrowse.pld("904.904",null).isEmpty())
        assertTrue(MercedesWorkshopBrowse.pld("471.900",2604).isEmpty())
        assertTrue(MercedesWorkshopBrowse.pld("904.000",2604).isEmpty())
        assertTrue(MercedesWorkshopBrowse.pld("904.904",2604).first().details.first().contains("6.0"))
        assertTrue(MercedesWorkshopBrowse.pld("904.904",2605).first().details.first().contains("4.3"))
    }
    @Test fun referenceCountsMatchCanonicalObjects() {
        assertEquals(MercedesAsamReference.pins.size,MercedesWorkshopBrowse.cards(MercedesWorkshopSection.ASAM).size)
        assertEquals(MercedesEngineComponentReference.entries.size,MercedesWorkshopBrowse.cards(MercedesWorkshopSection.ENGINE).size)
        assertEquals(12,MercedesWorkshopBrowse.cards(MercedesWorkshopSection.PSM).size)
        assertEquals(5,MercedesWorkshopBrowse.cards(MercedesWorkshopSection.EBS).size)
        assertEquals(4,MercedesWorkshopBrowse.cards(MercedesWorkshopSection.TCM).size)
        assertEquals(16,MercedesWorkshopBrowse.cards(MercedesWorkshopSection.ACM).size)
    }
}
