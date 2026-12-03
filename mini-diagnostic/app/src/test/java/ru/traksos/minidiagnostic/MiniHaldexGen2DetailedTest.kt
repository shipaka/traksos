package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniHaldexGen2DetailedTest {
    private val e=DisplayReferenceEdition.HALDEX_GEN2_INFO1
    private fun get(code:String)=MiniFullRepairCatalog.display(e,code)!!
    @Test fun allExistingGen2RowsHaveReviewedSourcePages(){
        HaldexExpandedReference.gen2ExportKeys().forEach { code ->
            val h=get(code)
            assertTrue(code,h.originalPageReviewed)
            assertTrue(code,h.materials.any{it.url.endsWith("#page=9")||it.url.endsWith("#page=10")})
        }
    }
    @Test fun electricalThresholdsAndNetworkRemainScoped(){
        assertTrue(get("PWR LO VOLT").measurements.any{it.contains("19 В")})
        assertFalse(get("PWR LO VOLT").measurements.any{it.contains("8 В")})
        assertTrue(get("PWR HI VOLT").measurements.any{it.contains("32 В")})
        assertTrue(get("PWR ISO7638 FAIL").measurements.any{it.contains("5 Ом")})
        assertTrue(get("TOWED CAN CONTROL LOSS").wiring!!.contains("6 и 7"))
        assertTrue(get("BRAKE PADS").wiring!!.contains("AUX4"))
        assertTrue(get("LAT ACC OC").wiring!!.contains("AUX5"))
        assertTrue(get("EPRV 21 HOLD OC").measurements.isEmpty())
        assertNull(get("EPRV 21 HOLD OC").wiring)
        assertTrue(get("EPRV 22 SLOW REC").materials.any{it.url.endsWith("#page=13")})
        assertTrue(get("AUX5").measurements.isEmpty())
    }
}
