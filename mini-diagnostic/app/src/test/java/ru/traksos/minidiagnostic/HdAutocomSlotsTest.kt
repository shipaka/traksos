package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class HdAutocomSlotsTest {
    private val prefix="9hdmb_icm_0003:1:18daf12e:"
    @Test fun coverageAndConflicts(){
        assertEquals(1431,HdAutocomSlots.bySpn.size)
        assertEquals(155,HdAutocomSlots.bySpn.values.toSet().size)
        assertTrue(HdAutocomSlots.describe(584).contains("расхождение"))
        assertTrue(HdAutocomSlots.describe(1807).contains("единица"))
    }
    @Test fun compareOnlyExplicitSpn(){
        val q=prefix+"spn1087:бар:1:u8:01/0.08:02/0.16:03/0.24"
        assertTrue(HdMeasuredScale.parse(q)!!.report.contains("Шкала совпала"))
        assertTrue(HdMeasuredScale.parse(q.replace("бар","кпа"))!!.report.contains("отличаются"))
        assertFalse(HdMeasuredScale.parse(q.replace("spn1087","p"))!!.report.contains("Шкала совпала"))
    }
    @Test fun highUnsignedValues(){
        val q=prefix+"test:ед:1:u32le:00000000/0:00000080/2147483648:ffffffff/4294967295"
        assertTrue(HdMeasuredScale.parse(q)!!.report.contains("4294967295"))
        assertNull(HdMeasuredScale.parse(q.replace("ffffffff","ffffff")))
    }
}