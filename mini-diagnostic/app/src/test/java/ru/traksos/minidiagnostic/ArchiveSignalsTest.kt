package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
import java.math.BigDecimal

class ArchiveSignalsTest {
    @Test fun limits(){
        val f=ArchiveSignals.Field(61444,190,"rpm",3,2,BigDecimal("0.125"),BigDecimal.ZERO,"об/мин",64255)
        assertEquals("1600 об/мин",f.value(byteArrayOf(0,0,0,0,50)))
        assertNull(f.value(ByteArray(4)))
        assertEquals("недоступно",f.value(byteArrayOf(0,0,0,0,-5)))
        assertNull(f.copy(offset=9).value(ByteArray(8)))
        assertEquals("недоступно",f.copy(spn=3216).value(ByteArray(8){0}))
        assertEquals("0 об/мин",f.copy(spn=3216,offset=0).value(byteArrayOf(0,0,0,0,21,31,31,0)))
    }
    @Test fun replay(){
        fun hex(s:String)=s.toByteArray().joinToString(" "){"%02X".format(it)}
        val log=listOf("START UTC_EPOCH_MS=1 MODE=j1939pilot","1 TX_ATTEMPT "+hex("*608V00_FE_CA\r"),"2 EVENT TX_OK","3 RX "+hex("*00 00 00\r"),
            "4 TX_ATTEMPT "+hex("*608V00_F0_04\r"),"5 EVENT TX_OK","6 RX "+hex("*00 00 00 00 "),"7 RX "+hex("00 32 FF FF FF\r"),"8 END FAILED").joinToString("\n")
        val results=mutableListOf<Int>()
        ArchiveSignals.replay(log){p,s,b->results.add(p);assertEquals(0,s);assertEquals(50,b[4].toInt())}
        ArchiveSignals.replay(log.replace(hex("*00 00 00\r"),hex("*01 00 00\r"))){_,_,_->fail()}
        assertEquals(listOf(61444),results)
    }
}