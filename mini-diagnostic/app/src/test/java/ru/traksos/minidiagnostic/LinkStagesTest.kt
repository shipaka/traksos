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
}