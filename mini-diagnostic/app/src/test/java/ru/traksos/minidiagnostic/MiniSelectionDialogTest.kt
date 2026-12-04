package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class MiniSelectionDialogTest {
    @Test fun caseInsensitiveAndMultipleWords(){
        assertTrue(miniSelectionMatches("Renault Trucks","  trucks renault  "))
        assertTrue(miniSelectionMatches("КамАЗ","камаз"))
        assertTrue(miniSelectionMatches("Mercedes-Benz","benz"))
        assertFalse(miniSelectionMatches("Volvo","DAF"))
    }
    @Test fun emptySearchPreservesCatalog(){
        assertTrue(TruckCatalog.candidates.all{miniSelectionMatches(it.maker,"  ")})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
