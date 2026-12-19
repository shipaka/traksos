package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class OemSampleMathTest {
    private fun calc(q:String) = PhoneCatalogIndex.search(emptyList(),"calc=$q",true).single()
    @Test fun recordedMeasurements() {
        assertTrue(calc("elc5 2,46 2,54").contains("0.08 В · вне"))
        assertTrue(calc("elc5 2.46 2.51").contains("0.05 В · в интервале"))
        assertTrue(calc("eas 141.9").contains("мл · в интервале"))
        assertTrue(calc("wheel 60.5").contains("Проверьте"))
        assertTrue(calc("lpos 100 200").contains("100 или более"))
        assertTrue(calc("axle -0.05").contains("° · в интервале"))
        assertTrue(calc("gauge 5.2 5.5").contains("-0.3 бар"))
        assertTrue(calc("level 2 4").contains("езда — вне"))
        assertTrue(calc("emd 500 510 800 790").contains("пары 1, 2"))
        assertTrue(calc("emd 500 510 800").contains("Проверьте"))
        assertTrue(calc("xpi 2100 1800 1700").contains("0–30 с · 400"))
        assertTrue(calc("dc12 100 100 100 100 100 106").contains("№6 · 5"))
    }
    @Test fun sameIdDifferentBrand() {
        val rows=listOf("8hdvolvo_lpos_1","8hdrenault_lpos_1").map {
            arrayOf("051","18DAF251",it,"1","68_1_500_x","","","1","HD")
        }
        val hit=PhoneCatalogIndex.search(rows,"oem=lpos 500",true).single()
        assertTrue(hit.contains("volvo"))
        assertTrue(hit.contains("до поиска · 2"))
        assertTrue(PhoneCatalogIndex.search(rows,"oem=lpos spn=190",true).isEmpty())
    }
}
