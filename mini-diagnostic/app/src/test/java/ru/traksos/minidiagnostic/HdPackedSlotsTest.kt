package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class HdPackedSlotsTest {
    private val key="9hdmb_icm_0003:1:18daf12e:"
    @Test fun masksAndSpecialValues(){
        assertEquals(54,HdPackedSlots.bySpn.size)
        assertTrue(HdPackedSlots.bySpn.keys.intersect(HdAutocomSlots.bySpn.keys).isEmpty())
        for(f in HdPackedSlots.bySpn.values){
            assertNull(f.status(f.last.toLong()))
            assertEquals("нет данных",f.status(f.unavailable.toLong()))
            if(f.last+1<f.unavailable) assertEquals("ошибка",f.status(f.last+1L))
        }
    }
    @Test fun fitIgnoresNeighbourBitsAndRejectsReserved(){
        val q=key+"spn2660:%:1:bits10:00fc/0:0001/25.6:00fe/51.2"
        assertTrue(HdMeasuredScale.parse(q)!!.report.contains("Шкала совпала"))
        assertNull(HdMeasuredScale.parse(q+":fd03/102.1"))
        assertNotNull(HdMeasuredScale.parse(key+"spn1811:об:1:bits6:c0/-32:20/0:bd/29"))
        assertNull(HdMeasuredScale.parse(key+"spn4154:%:1:bits4:00/0:04/0.5:08/1"))
    }
}