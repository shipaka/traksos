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
        val nox=ArchiveSignals.Field(61454,3216,"NOx",0,2,BigDecimal("0.05"),BigDecimal("-200"),"ppm",64255)
        assertEquals("NOx · готовность не подтверждена",nox.value(ByteArray(8)))
        assertEquals("недоступно",nox.value(ByteArray(8){-1}))
        assertEquals("0 ppm",nox.value(byteArrayOf(-96,15,0,0,21,31,31,0)))
    }
    @Test fun replay(){
        fun hex(s:String)=s.toByteArray().joinToString(" "){"%02X".format(it)}
        // A real local export has identity, route and TX confirmations.
        val l=J1939JournalReplayTest.Log()
        l.route()
        l.tx("*608V00_FE_CA","*00 00 00\r")
        l.tx("*608V00_F0_04","*00 00 00 00 00 32 FF FF FF\r")
        l.tx("*607",null)
        val log=l.finish("FAILED")
        val results=mutableListOf<Int>()
        ArchiveSignals.replay(log){p,s,b->results.add(p);assertEquals(0,s);assertEquals(50,b[4].toInt())}
        ArchiveSignals.replay(log.replace(hex("*00 00 00\r"),hex("*01 00 00\r"))){_,_,_->fail()}
        assertEquals(listOf(61444),results)
        val dec=log.replace(hex("*00 00 00\r"),hex("*0 0 0\r"))
            .replace(hex("*00 00 00 00 00 32 FF FF FF\r"),hex("*0 0 0 0 0 50 255 255 255\r"))
        assertTrue(BluetoothReadingReview.rows(dec).any{it.contains("1600 об/мин")})
        assertTrue(BluetoothReadingReview.rows(log).any{it.contains("1600 об/мин")})
        val mixed=dec.replace(hex("*0 0 0 0 0 50 255 255 255\r"),hex("*0 0 0 0 0 50 FF FF FF\r"))
        ArchiveSignals.replay(mixed){_,_,_->fail()}
        val scania=dec.replace(hex("*608V00_F0_04\r"),hex("*608V00_FF_87\r"))
            .replace(hex("*0 0 0 0 0 50 255 255 255\r"),hex("*0 125 255 255 0 50 255 255 255\r"))
        assertTrue(BluetoothReadingReview.rows(scania).any{it.contains("50.0%")})
    }
}