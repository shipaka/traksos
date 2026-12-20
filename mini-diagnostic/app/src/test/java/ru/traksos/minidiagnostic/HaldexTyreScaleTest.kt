package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class HaldexTyreScaleTest {
    @Test fun exactDecimalAndInvalidInputs() {
        assertEquals("298.8", HaldexTyreScale.calculate("332","90")?.toPlainString())
        assertEquals("265.2", HaldexTyreScale.calculate("331,5","80")?.toPlainString())
        assertNull(HaldexTyreScale.calculate("0","80"))
        assertNull(HaldexTyreScale.calculate("314","90.5"))
        assertNull(HaldexTyreScale.calculate("NaN","100"))
        assertTrue(HaldexTyreScale.warning("305/70r22,5")!!.contains("две"))
        assertNull(HaldexTyreScale.warning("305/70 R 22"))
    }
}
