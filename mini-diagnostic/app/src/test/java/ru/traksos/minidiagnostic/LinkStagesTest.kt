package ru.traksos.minidiagnostic
import org.junit.Test
import org.junit.Assert.*
class LinkStagesTest {
    private fun hex(s:String)=s.toByteArray().joinToString(" "){"%02X".format(it)}
    private fun exchange(cmd:String,rx:String)="10 TX_ATTEMPT "+hex(cmd+"\r")+"\n11 EVENT TX_OK\n12 RX "+hex("*")+"\n7974 RX "+hex(rx+"\r")+"\n"
    @Test fun rejected(){
        for(r in CdpJ1939Route.entries){
            val log="START MODE=j1939pilot\n"+exchange(r.initCommand,"!")+"8000 END FAILED"
            val row=LinkStages.rows(log).single()
            assertTrue(row.contains("7964 мс") && row.contains("отказ") && row.contains(r.label))
            assertTrue(LinkStages.rows(log.replace("TX_OK","FAILED")).single().contains("отправка"))
            assertTrue(LinkStages.rows(log.replace("7974 RX","9 RX")).single().contains("повреждённая"))
        }
    }
    @Test fun separate(){
        val log="START MODE=mp3snapshot\n"+exchange(Mp3Snapshot.MR.init,"2")+
            exchange("*608_87_A8_F2_21_03_FF_FF_FF_FF_FF","!")
        val rows=LinkStages.rows(log)
        assertTrue(rows.first().contains("подтвердил открытие"))
        assertTrue(rows.last().contains("2103 · A8 · отказ"))
        val pending=log.substringBeforeLast("7974 RX")+"7974 RX "+hex("255\r")
        assertTrue(LinkStages.rows(pending).last().contains("итог не подтверждён"))
        assertTrue(LinkStages.rows(pending+"\n9000 RX "+hex("*!\r")).last().contains("получен отказ"))
    }
    @Test fun ninePrechecks(){
        for(p in AddressedFaultProfile.entries.filter{it.fieldRequest==null}){
            val plan=AddressedPrecheck.forProfile(p)
            val long=p in setOf(AddressedFaultProfile.GM,AddressedFaultProfile.INS,AddressedFaultProfile.EAPU,
                AddressedFaultProfile.SUSPENSION,AddressedFaultProfile.FM)
            val data=if(long)"98 241 134"+" 0".repeat(16) else "97 3 10 3 14 255 255"
            val log="START MODE=mp3snapshot\n1 EVENT MP3_PRECHECK\n"+exchange(plan.query,data)
            val expected=if(long)"эхо 62 F1 86" else "эхо 61 03"
            assertTrue(LinkStages.rows(log).single().contains(expected))
            assertTrue(BluetoothReadingReview.rows(log).any{it.contains(expected)})
            assertFalse(LinkStages.rows(log.replace("7974 RX","10 RX")).single().contains(expected))
            for(bad in listOf(data.substringBeforeLast(" ")+" 256",data+"\r*2",data.substringBeforeLast(" ")))
                assertFalse(LinkStages.rows("START MODE=mp3snapshot\n"+exchange(plan.query,bad)).single().contains(expected))
            for(cmd in listOf(plan.opening,p.opening))
                assertTrue(LinkStages.rows("START MODE=mp3snapshot\n"+exchange(cmd,"2")).single().contains("подтвердил открытие"))
        }
    }
    @Test fun noCrossing(){
        val log="START MODE=j1939pilot\n"+exchange("*607","1")
        assertTrue(LinkStages.rows(log).single().contains("адаптер вернул 1"))
        for(marker in listOf("13 EVENT SPP_DISCONNECTED","13 EVENT TX_OK","13 END FAILED"))
            assertFalse(LinkStages.rows(log.replace("7974 RX","$marker\n7974 RX")).single().contains("адаптер вернул"))
        assertTrue(LinkStages.rows(log+log).isEmpty())
        val mp="START MODE=mp3snapshot\n1 EVENT MP3_CHECK_ONLY\n"+exchange("*203","0 2472")
        assertTrue(BluetoothReadingReview.rows(mp).any{it.contains("24.72 В") && it.contains("свободен")})
    }
}