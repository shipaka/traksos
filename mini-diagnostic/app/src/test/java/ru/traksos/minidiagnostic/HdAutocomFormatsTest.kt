package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class HdAutocomFormatsTest {
    private val key="9hdmb_icm_0003:1:18daf12e:"
    @Test fun coverage() {
        val ids=HdAutocomFormats.bySpn
        assertEquals(1742,ids.size)
        assertEquals(1648,ids.values.count { it.bits>0 })
        assertTrue(ids.keys.intersect(HdAutocomSlots.bySpn.keys+HdPackedSlots.bySpn.keys).isEmpty())
    }
    @Test fun explicitPositionOnly() {
        val q=HdSignalBindings.prepare(arrayOf("slot="+key+"spn597:2:4:ffef"))
        assertTrue(q.accepts("9hdmb_icm_0003",true))
        assertTrue(q.describe("9hdmb_icm_0003").contains("исходный код 2"))
        assertNull(HdMeasuredScale.lookup(key+"spn597:2:7:ffef"))
        assertNull(HdMeasuredScale.lookup(key+"spn597:2:4:ff"))
        assertNull(HdMeasuredScale.lookup(key+"spn190:1:0:00"))
        assertNull(HdMeasuredScale.parse(key+"spn597:код:1:u8:00/0:01/1:02/2"))
        assertNotNull(HdMeasuredScale.lookup(key+"spn190"))
        assertNull(HdMeasuredScale.lookup(key.replace(":1:",":9:")+"spn190"))
    }
}