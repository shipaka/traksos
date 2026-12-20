package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class HdDoseReviewTest {
    @Test fun thresholdsUseUnroundedMeasurements() {
        val modes = HdDoseReview.modes
        val mercedes = modes.single { it.strict }
        assertTrue(HdDoseReview.review(mercedes, "250,00").contains("строго"))
        assertTrue(HdDoseReview.review(mercedes, "250.01").contains("выполнено"))
        val daf = modes.single { it.label.startsWith("DAF") }
        assertTrue(HdDoseReview.review(daf, "116,1").startsWith("В указанном"))
        assertTrue(HdDoseReview.review(daf, "141.901").contains("0,001"))
        val medium = modes.single { it.seconds == 330 }
        assertTrue(HdDoseReview.review(medium, "220").contains("40 мл/мин"))
        val scania = modes.single { it.minimum.isEmpty() }
        assertTrue(HdDoseReview.review(scania, "0", "110").contains("-110"))
        assertTrue(HdDoseReview.review(scania, "0", "0").contains("положительный"))
        assertTrue(HdDoseReview.review(medium, "-1").startsWith("Введите"))
    }
}
