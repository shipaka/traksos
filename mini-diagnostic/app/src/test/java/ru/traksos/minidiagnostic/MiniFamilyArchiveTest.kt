package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class MiniFamilyArchiveTest {
    @Rule @JvmField val folder=TemporaryFolder()

    private val marker="*225 255 255 255 255 255 255"
    private val record="*225 254 198 12 143 0 255 225 1 198 12 2 1 255"
    private val code="*87 1 16 10 231 1 32 9 10 12 88 41"

    // Export with the production journal. Each response is split across RX lines.
    private fun capture(mode:String,reply:String,terminal:String="SPP_CONNECTED",lostClose:Boolean=false,onLocal:(String)->Unit={}):String {
        val journal=AutocomLocalJournal(folder.newFolder())
        var clock=0L
        val session=journal.begin(mode,123L){clock++}
        session.networkSelection("PRIVATE_SELECTION")
        session.event("SPP_CONNECTED")
        fun exchange(tx:String,rx:String) {
            session.bytes("TX_ATTEMPT",(tx+"\r").toByteArray())
            session.event("TX_OK")
            session.bytes("RX",rx.toByteArray())
            session.bytes("RX",byteArrayOf(13))
        }
        val scania=mode=="scaniaS6"
        if(scania)session.event("S6_TARGET_0B")
        repeat(2){pass->
            exchange("*203","*0 2450")
            if(pass==0)exchange("*20A","*CDP+")
            exchange("*200","*123456")
            exchange("*201","*3201")
            exchange("*60b","*128")
            exchange("*60bc","*121")
        }
        if(scania){
            exchange("*66A_1_250_18DA0BFA_18DAFA0B_000_0","*256")
            repeat(3){exchange("*608_1A_80","*90 128 65 66 67 68")}
            repeat(2){exchange("*203","*1 2450")}
            exchange("*608_17_FF_FF",reply)
            exchange("*607","*1")
        }else if(mode=="wabcoTebs"){
            exchange("*66B_1_125_18CEC8F1_18CEF1C8_000_0B_18CEC8F1_0B_01_3E_FF_FF_FF_FF_FF_100#","*256")
            if(reply.isEmpty()){
                session.bytes("TX_ATTEMPT","*606T\r".toByteArray())
                session.event("TX_OK")
                clock+=35_000L
            }else exchange("*606T",reply)
            if(lostClose){
                session.bytes("TX_ATTEMPT","*607\r".toByteArray())
                session.event("TX_OK")
            }else{
                exchange("*607","*1")
                exchange("*203","*0 2450")
            }
        }else{
            fun open(){
                exchange("*66C_6E_125_0_4F0_4F1","*2")
                exchange("*605_P_FF","*255")
                exchange("*605_E_FA","*250")
                exchange("*605_K_100_4F0_FA_3E_FF_FF_FF_FF_FF_FF","*100")
                exchange("*606_T","*2")
            }
            open()
            exchange("*608_22_00_00","*98 0 0 9 2 17 10")
            exchange("*607_82","*1")
            repeat(2){exchange("*203","*0 2450")}
            open()
            exchange("*608_10_01","*80 1 255 255 255 255 255")
            exchange("*203","*1 2450")
            exchange("*606_1_A1_01",reply)
            if(reply==record)exchange("*606_1_A1_02",marker)
            exchange("*607_82","*1")
        }
        check(journal.end(session,terminal,"Код 9999"))
        // The export appends a blank separator after each original log.
        // Feed the local reader the same file the History screen actually opens.
        onLocal(journal.readingFiles().single().readText())
        return ByteArrayOutputStream().also{journal.exportTo(it)}.toString("UTF-8")
    }

    private fun parse(txt:String)=UsbParameterArchive.parse(txt.byteInputStream())

    @Test fun lostCloseKeepsOnlyConfirmedTransport(){
        var file=""
        val log=capture("wabcoTebs","*2","FAILED",lostClose=true){file=it}
        val local=BluetoothReadingReview.rows(file).joinToString(" ")
        assertTrue(local,"*2" in local && "Закрытие канала" in local)
        val imported=parse(log)
        assertTrue(imported.sessions.toString(),imported.sessions.any{"*2" in it && "Закрытие канала" in it})
        assertTrue(imported.faults.isEmpty())
    }

    @Test fun transportAckInLiveAndLegacyJournal(){
        for(end in listOf("SPP_CONNECTED","FAILED")){
            var file=""
            val log=capture("wabcoTebs","*2",end){file=it}
            val local=BluetoothReadingReview.rows(file).joinToString(" ")
            assertTrue(local,"Адаптер подтвердил обмен" in local && "Ошибки не запрашивались" in local)
            val imported=parse(log)
            assertTrue(imported.sessions.any{"Адаптер подтвердил обмен" in it})
            assertTrue(imported.faults.isEmpty())
        }
    }
    @Test fun wabcoIsConnectionEvidenceOnlyEvenWithAListShapedResponse(){
        for((raw,expected) in listOf("" to "35 секунд","*!" to "Получен отказ",code to "без подтверждения блока")){
            var file=""
            val log=capture("wabcoTebs",raw,"FAILED"){file=it}
            assertEquals(file+"\n",log.substringAfter(".log ---\n"))
            val local=BluetoothReadingReview.rows(file).joinToString(" ")
            assertTrue(local,expected in local && "Ошибки не запрашивались" in local)
            val imported=parse(log+log)
            assertEquals(1,imported.sessions.count{"WABCO TEBS E" in it && expected in it})
            assertFalse(imported.faults.any{"4106" in it || "WABCO" in it})
            assertFalse("4106" in local || "9999" in local)
            val broken=log.replace("END FAILED","END CANCELLED")
            assertTrue(parse(broken).sessions.any{"Проверка отменена" in it})
        }
    }

    @Test fun restoredFromTwoExportsWithoutRepeatingUuidOrLeakingMetadata(){
        val scania=capture("scaniaS6",code)
        val knorr=capture("knorrTebs",record)
        val result=parse(scania+knorr+scania.replace("\n","\r\n"))
        assertTrue("повторы UUID 1" in result.source)
        assertEquals(1,result.faults.count{"Код 4106" in it})
        assertTrue(result.faults.any{"SPP №1" in it && "Scania" in it && "0B" in it && "4106" in it})
        assertTrue(result.faults.any{"SPP №2" in it && "Knorr" in it && "143" in it})
        assertFalse(result.faults.any{"9999" in it || "123456" in it || "PRIVATE_SELECTION" in it})
    }

    @Test fun onlyConfirmedListsCanShowEmpty(){
        val scania=capture("scaniaS6","*87 0")
        val knorr=capture("knorrTebs",marker)
        val good=parse(scania+knorr).faults
        assertTrue(good.any{"пустой список" in it})
        assertTrue(good.any{"без записей" in it})
        val broken=parse(scania.replace("END SPP_CONNECTED","END CANCELLED")+
            knorr.replace("END SPP_CONNECTED","END FAILED")+
            capture("knorrTebs","*127 161 51","FAILED")).faults
        assertTrue(broken.any{"Отказ" in it})
        assertFalse(broken.any{"пустой список" in it || "без записей" in it})
        assertTrue(parse(capture("scaniaS6",code,"CANCELLED")).faults.any{"4106" in it && "частичные" in it})
    }

    @Test fun missingSendOrDifferentAddressCannotBorrowAnotherSessionsReply(){
        val data=capture("scaniaS6",code)
        val wrong=data.replace("S6_TARGET_0B","S6_TARGET_00")
        val noSend=capture("scaniaS6",code).replaceFirst(Regex("[0-9]+ EVENT TX_OK\n"),"")
        val missingEnd=capture("scaniaS6",code).substringBeforeLast(" END ")
            .substringBeforeLast('\n')+"\n"
        assertFalse(parse(wrong+noSend+missingEnd).faults.any{"4106" in it})
        try {
            parse(data+wrong)
            fail("Conflicting copies of one session")
        } catch (_:IllegalArgumentException) {}
    }
}
