package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TrailerCodeReferenceTest {
    private fun read(s:String) = TrailerCodeReference.search(s).single()
    @Test fun partNumberIsNotCompatibility() {
        assertTrue(read("k019300v02").contains("G2.0 Premium"))
        assertTrue(read("K019301").contains("Нет расшифровки"))
        assertTrue(read("K027900").contains("TEPM-P"))
    }
    @Test fun lampGroups() {
        assertTrue(read("a18 2 3").contains("DFB"))
        assertTrue(read("A18 3 3").contains("Нет расшифровки"))
        assertTrue(read("KB3TA 2 4 3").contains("Правый датчик 1"))
        assertTrue(read("KB3TA 5 11 3").contains("высокое напряжение"))
        assertTrue(read("KB3TA 5 11 5").contains("тип не определён"))
    }
    @Test fun modalGroupsAndGaps() {
        assertTrue(read("modal 01").contains("1A"))
        assertTrue(read("modal 1").contains("Нет расшифровки"))
        assertTrue(read("modal 26").contains("3B"))
        assertTrue(read("modal 68").contains("разгрузка"))
        assertTrue(read("modal 88").contains("на плюс"))
        assertTrue(read("modal 84").contains("Нет расшифровки"))
        assertTrue(read("modal cc").contains("Служебное"))
    }
    @Test fun onlyListedCompatibilityNumbers() {
        assertTrue(read("cn-1093").contains("повреждён"))
        assertTrue(read("CN-1101").contains("неполная"))
        assertTrue(read("CN-1102").contains("Нет расшифровки"))
        assertTrue(read("CN-7001").contains("Premium"))
    }
}
