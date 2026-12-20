package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class TruckReadChoiceTest {
    @Test fun neverGuess() {
        val truck = TruckCandidate("МАЗ",listOf("5440"))
        assertNull(TruckReadChoice.manual(null,"5440",2013))
        assertNull(TruckReadChoice.manual(truck,"Actros",2013))
        for (year in listOf(null,1989,2027)) assertNull(TruckReadChoice.manual(truck,"5440",year))
        assertTrue(TruckReadChoice.automatic.references.isEmpty())
    }

    @Test fun everyListedFamilyCanBeSelectedWithoutAnOemProfile() {
        for (truck in TruckCatalog.candidates) for (model in truck.families) {
            val choice = requireNotNull(TruckReadChoice.manual(truck,model,2013))
            assertTrue(choice.label.endsWith("${truck.maker} · $model · 2013"))
        }
    }

    @Test fun catalogueAliasesAreDisplayOnly() {
        fun choice(make:String, model:String, year:Int = 2008) = requireNotNull(
            TruckReadChoice.manual(TruckCatalog.candidates.single { it.maker == make }, model, year))
        assertEquals(2,choice("IVECO","Trakker").references.size)
        assertTrue(choice("IVECO","Trakker Euro 6").references.isEmpty())
        for (model in listOf("Magnum","Premium","Midlum","Kerax")) {
            val item = choice("Renault Trucks",model)
            assertTrue(item.label.contains("Renault Trucks"))
            assertTrue(item.references.single().contains("не подтверждён"))
        }
        assertTrue(choice("Haller Benelux","Magnum").references.isEmpty())
        val partial = choice("IVECO","Eurocargo")
        assertTrue(partial.references.isEmpty())
        assertTrue(partial.limitation.orEmpty().contains("12–18 т"))
        assertNull(choice("IVECO","Eurocargo",2009).limitation)
        assertNull(choice("IVECO","Eurocargo CNG Euro 6").limitation)
    }
}
