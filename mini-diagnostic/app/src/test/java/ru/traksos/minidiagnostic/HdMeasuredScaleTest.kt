package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class HdMeasuredScaleTest {
    private val key="9hdmb_icm_0003:1:18daf12e:ch:v:2:s16le:"
    private val samples="00ffff/-1:000200/0:000500/1"

    @Test fun exactFractionAndScope() {
        val q=HdSignalBindings.prepare(arrayOf("fit=$key$samples"))
        assertNull(q.error)
        assertTrue(q.accepts("9hdmb_icm_0003",true))
        assertFalse(q.accepts("9hdmb_icm_0003",false))
        assertFalse(q.accepts("8hdmb_cgw_1",true))
        assertTrue(q.describe("9hdmb_icm_0003").contains("(1/3) × raw + (-2/3)"))
    }
    @Test fun scopeIsVariantSpecific() {
        assertTrue(HdScanScope.matches("8hdvolvobus_tecu_1","bus"))
        assertFalse(HdScanScope.matches("8hdvolvobus_tecu_1","hdname"))
        assertTrue(HdScanScope.matches("8hdallison_gen5_styr","supplier"))
        assertNull(HdScanScope.exact("8hdallison_gen5_styr","2","18DAF903"))
        assertNotNull(HdScanScope.exact("8hdallison_gen5_styr","2","18DAF9031"))
        assertTrue(HdSignalBindings.prepare(arrayOf("block=bus")).accepts("8hdvolvobus_tecu_1",true))
    }
    @Test fun rateUnitsAreAccepted() {
        assertNotNull(HdMeasuredScale.parse(key.replace(":v:",":км/ч:")+samples))
    }
    @Test fun rejectsAmbiguity() {
        for(s in listOf(key.replace(":1:",":9:")+samples,key+samples+":000200/1",
            key+samples.dropLast(1)+"2",key+"00ff/0:0000/1:0001/2",key+samples.substringBeforeLast(':')))
            assertNull(HdMeasuredScale.parse(s))
    }
}