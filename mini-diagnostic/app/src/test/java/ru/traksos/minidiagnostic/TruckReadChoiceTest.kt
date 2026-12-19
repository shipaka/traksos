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
}
