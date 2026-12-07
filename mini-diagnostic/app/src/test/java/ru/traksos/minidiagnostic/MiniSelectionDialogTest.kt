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
    @Test fun faultSearchMatchesCodeAndDescription(){
        val text="SPN 100 / FMI 3 Давление масла Напряжение выше нормы"
        assertTrue(miniSelectionMatches(text,"SPN 100"))
        assertTrue(miniSelectionMatches(text,"100 fmi 3"))
        assertTrue(miniSelectionMatches(text,"давление масла"))
        assertFalse(miniSelectionMatches(text,"SPN 200"))
        assertFalse(miniSelectionMatches(text,"температура"))
    }
    @Test fun emptySearchPreservesCatalog(){
        assertTrue(TruckCatalog.candidates.all{miniSelectionMatches(it.maker,"  ")})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
