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
        val log=listOf("START UTC_EPOCH_MS=1 MODE=j1939pilot","1 TX_ATTEMPT "+hex("*608V00_FE_CA\r"),"2 EVENT TX_OK","3 RX "+hex("*00 00 00\r"),
            "4 TX_ATTEMPT "+hex("*608V00_F0_04\r"),"5 EVENT TX_OK","6 RX "+hex("*00 00 00 00 "),"7 RX "+hex("00 32 FF FF FF\r"),"8 END FAILED").joinToString("\n")
        val results=mutableListOf<Int>()
        ArchiveSignals.replay(log){p,s,b->results.add(p);assertEquals(0,s);assertEquals(50,b[4].toInt())}
        ArchiveSignals.replay(log.replace(hex("*00 00 00\r"),hex("*01 00 00\r"))){_,_,_->fail()}
        assertEquals(listOf(61444),results)
        val dec=log.replace(hex("*00 00 00\r"),hex("*0 0 0\r"))
            .replace(hex("*00 00 00 00 "),hex("*0 0 0 0 "))
            .replace(hex("00 32 FF FF FF\r"),hex("0 50 255 255 255\r"))
        assertTrue(BluetoothReadingReview.rows(dec).any{it.contains("1600 об/мин")})
        assertTrue(BluetoothReadingReview.rows(log).any{it.contains("1600 об/мин")})
        val mixed=dec.replace(hex("0 50 255 255 255\r"),hex("0 50 FF FF FF\r"))
        ArchiveSignals.replay(mixed){_,_,_->fail()}
        val scania=dec.replace(hex("*608V00_F0_04\r"),hex("*608V00_FF_87\r"))
            .replace(hex("*0 0 0 0 "),hex("*0 125 255 255 "))
        assertTrue(BluetoothReadingReview.rows(scania).any{it.contains("50.0%")})
    }

    private fun power():String {
        fun hex(s:String)=s.toByteArray().joinToString(" "){"%02X".format(it)}
        return listOf("START UTC_EPOCH_MS=1 MODE=j1939pilot",
            "1 TX_ATTEMPT "+hex("*608V00_FE_CA\r"),"2 EVENT TX_OK","3 RX "+hex("*21 00 00\r"),
            "4 TX_ATTEMPT "+hex("*608V00_FE_F7\r"),"5 EVENT TX_OK","6 RX "+hex("*21 FF FF FF FF "),
            "7 RX "+hex("F4 01 E0 01\r"),"8 END FAILED").joinToString("\n")
    }
    @Test fun switchedSupplyFromMatchedSource(){
        val rows=BluetoothReadingReview.rows(power())
        assertTrue(rows.any{it.contains("SA 21 · SPN 158") && it.endsWith("24 В")})
        assertTrue(rows.any{it.contains("SA 21 · SPN 168") && it.endsWith("25 В")})
        assertTrue(rows.any{it.contains("Положение ключа неизвестно")})
        fun hex(s:String)=s.toByteArray().joinToString(" "){"%02X".format(it)}
        val dec=power().replace(hex("*21 00 00\r"),hex("*33 0 0\r"))
            .replace(hex("*21 FF FF FF FF "),hex("*33 255 255 255 255 "))
            .replace(hex("F4 01 E0 01\r"),hex("244 1 255 255\r"))
        assertTrue(BluetoothReadingReview.rows(dec).any{it.contains("SA 21 · SPN 158") && it.endsWith("недоступно")})
        val mismatch=power().replace(hex("*21 00 00\r"),hex("*22 00 00\r"))
        ArchiveSignals.replay(mismatch){_,_,_->fail()}
    }
    @Test fun brokenSessionCannotSupplyPower(){
        for(event in listOf("SPP_DISCONNECTED","TX_FAILED reason","TX_OK","SPP_CONNECTED","J1939_ROUTE_CAN_6_14_500","CANCELLED")){
            val log=power().replace("7 RX","6 EVENT "+event+"\n7 RX")
            ArchiveSignals.replay(log){_,_,_->fail(event)}
        }
        for(line in listOf("0 EVENT reset","START UTC_EPOCH_MS=2 MODE=j1939pilot","--- SESSION next ---")){
            ArchiveSignals.replay(power().replace("4 TX",line+"\n4 TX")){_,_,_->fail(line)}
        }
    }
}