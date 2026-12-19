package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class OemReferenceMathTest {
    private fun calc(q:String) = PhoneCatalogIndex.search(emptyList(),q,true).single()
    @Test fun referenceExamples() {
        assertTrue(calc("calc=traxon 1,12 2.33").contains("345 сотых"))
        assertTrue(calc("calc=traxon 19").contains("1900 сотых"))
        assertTrue(calc("calc=traxon 1.005").contains("Округление"))
        assertTrue(calc("calc=haldex 314 80").contains("251.2"))
        assertTrue(calc("calc=haldex 314 80.5").contains("Недопустимые"))
        assertTrue(calc("calc=conflicts").contains("295/80 R 22.5"))
        assertTrue(calc("calc=intarder 50 217").contains("в пределах"))
        assertTrue(calc("calc=intarder 50 217.1").contains("выше 5"))
        assertTrue(calc("calc=intarder 25 100").contains("нет тока"))
    }
}
