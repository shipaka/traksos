package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
import java.math.BigDecimal
class HdAutocomReferenceTest {
    @Test fun exactIdentity(){
        val n="8hdmb_mux1_2_3_1"
        assertNotNull(HdAutocomReference.exact(n,"1","21"))
        assertNotNull(HdAutocomReference.exact(n,"1","47"))
        assertNull(HdAutocomReference.exact(n,"2","21"))
        assertNull(HdAutocomReference.exact(n,"1","22"))
        assertFalse(HdAutocomReference.documented("9hdmanehla_can_1_dtc"))
    }
    @Test fun serviceOnly(){
        assertEquals(345L,HdAutocomReference.traxonHundredths(BigDecimal("1.12"),BigDecimal("2.33")))
        assertEquals(1900L,HdAutocomReference.traxonHundredths(BigDecimal("19")))
        assertNull(HdAutocomReference.traxonHundredths(BigDecimal("1.234")))
        val q=HdSignalBindings.prepare(arrayOf("part=81258067000"))
        assertTrue(q.accepts("9hdmantuer_trw_tgx_1",true))
        assertTrue(q.describe("9hdmantuer_trw_tgx_1").contains("81.25806-7015"))
        assertFalse(q.accepts("9hdmb_dcmd_000005",true))
        assertTrue(HdAutocomReference.door("81.25806-7001")!!.contains("3600"))
        assertNull(HdAutocomReference.door("81.25806-7099"))
    }
}
