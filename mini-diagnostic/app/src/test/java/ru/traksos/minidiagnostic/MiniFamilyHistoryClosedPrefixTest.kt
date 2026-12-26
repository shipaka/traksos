package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream

class MiniFamilyHistoryClosedPrefixTest {
    @Rule @JvmField val folder=TemporaryFolder()
    private fun exercise(terminal:String, partialBytes:Boolean=true):String {
        val journal=AutocomLocalJournal(folder.newFolder())
        var time=0L
        val s=journal.begin("scaniaS6",1234567L){time++}
        s.event("SPP_CONNECTED")
        val b=ByteArray(360){32}
        listOf(121 to "EMS S6",129 to "DC1224 ",179 to "HPI ").forEach{(offset,value)->value.toByteArray(Charsets.US_ASCII).copyInto(b,offset)}
        val identity="*90 128 "+b.joinToString(" "){(it.toInt() and 255).toString()}
        var opened=false
        val live=MiniScaniaRead.read(null,{cmd->
            s.bytes("TX_ATTEMPT",(cmd+"\r").toByteArray())
            s.event("TX_OK")
            if(cmd.startsWith("*66A_1_250_18DA0B")){
                if(partialBytes)s.bytes("RX","*25".toByteArray())
                throw java.io.IOException("synthetic disconnect after partial RX")
            }
            val answer=when{
                cmd.startsWith("*66A_")-> {opened=true;"*256"}
                cmd=="*203"->if(opened)"*1 2400" else "*0 2400"
                cmd=="*20A"->"*CDP+"
                cmd=="*200"->"*123456"
                cmd=="*201"->"*3201"
                cmd=="*60b"->"*128"
                cmd=="*60bc"->"*121"
                cmd=="*608_1A_80"->identity
                cmd=="*608_17_FF_FF"->"*87 1 34 0 1 2 3 4 5 6 7 8"
                cmd=="*607"->{opened=false;"*1"}
                else->error(cmd)
            }
            s.bytes("RX",answer.toByteArray())
            s.bytes("RX",byteArrayOf(13))
            answer
        },s::event){_,_->}
        assertTrue(journal.end(s,terminal,"Interrupted after partial next-block RX"))
        val file=journal.readingFiles().single()
        val rawBytes=file.readBytes()
        val log=rawBytes.toString(Charsets.UTF_8)
        assertTrue(log.endsWith("\n"))
        assertTrue(log.lineSequence().any{it.contains(" END "+terminal+" ")})
        val source=live.blocks.first{it.id=="S6_00"}
        assertTrue(source.complete); assertTrue(source.responded)
        assertTrue(source.codes.single().startsWith("Код 8704"))
        assertTrue(MiniScaniaFaultReference.ambiguous(source.oemReference,source.codes.single()))
        assertFalse(live.blocks.first{it.id=="S6_0B"}.complete)
        assertTrue(live.blocks.first{it.id=="S6_0B"}.codes.isEmpty())
        val raw=ByteArrayOutputStream().also{journal.exportCompletedTo(it)}.toString("UTF-8")
        assertTrue(raw.contains(log))
        assertArrayEquals(rawBytes,file.readBytes())
        val archive=MiniFamilyHistory.scania(log)!!
        val first=archive.blocks.first{it.id=="S6_00"}
        val second=archive.blocks.first{it.id=="S6_0B"}
        val csv=MiniScaniaHistoryExport.render(1,log).joinToString("")
        println("terminal=$terminal, actual archive terminal='${archive.terminal}', safe=${archive.safeScope}, first complete=${first.complete}, first code=${first.codes.single().substringBefore('\n')}, reference=${archive.reference(first)}, second complete=${second.complete}, csv=$csv")
        assertTrue(archive.safeScope)
        assertTrue(first.complete); assertTrue(first.codes.single().startsWith("Код 8704"))
        assertFalse(second.complete); assertTrue(second.codes.isEmpty())
        assertFalse(archive.clean); assertFalse(archive.fullyReplayed)
        assertEquals("Explicit failure terminal must be retained for already closed block",terminal,archive.terminal)
        assertTrue("Closed first block should retain existing scoped reference, not the unfinished second block",MiniScaniaFaultReference.ambiguous(archive.reference(first),first.codes.single()))
        assertNull(archive.reference(second))
        assertTrue(csv.contains("\"8704\",\"CLOSED_BLOCK_PARTIAL_SESSION\",\"AMBIGUOUS\",\"UNKNOWN\""))
        assertFalse(csv.contains("EMPTY_LIST_CONFIRMED"))
        assertFalse(csv.contains("COMPLETE_LIST"))
        assertTrue(csv.contains("\"0B\",\"\",\"LIST_UNREAD\""))
        assertArrayEquals(rawBytes,file.readBytes())
        return log
    }
    private fun assertUnsafe(log:String){
        val archive=MiniFamilyHistory.scania(log)!!
        val first=archive.blocks.first{it.id=="S6_00"}
        val second=archive.blocks.first{it.id=="S6_0B"}
        assertFalse(archive.safeScope)
        assertFalse(archive.clean)
        assertFalse(archive.fullyReplayed)
        assertTrue(first.complete)
        assertTrue(first.codes.single().startsWith("Код 8704"))
        assertNull(archive.reference(first))
        assertFalse(second.complete)
        assertTrue(second.codes.isEmpty())
        assertNull(archive.reference(second))
        val csv=MiniScaniaHistoryExport.render(1,log).joinToString("")
        assertTrue(csv.contains("\"8704\",\"PARTIAL\",\"UNRESOLVED\""))
        assertFalse(csv.contains("EMPTY_LIST_CONFIRMED"))
        assertFalse(csv.contains("CLOSED_BLOCK_PARTIAL_SESSION"))
    }
    @Test fun confirmedSendWithoutAnyRxPreservesClosedPrefix(){exercise("FAILED",false)}
    @Test fun damagedOrFalseTerminalNeverPromotesScope(){
        val log=exercise("FAILED")
        val rows=log.trimEnd('\n').lines()
        val end=rows.last()
        val index=rows.indexOfLast{it.endsWith(" RX 2A 32 35")}
        assertTrue(index>0)
        val rx=rows[index]
        assertTrue(rows[index-1].endsWith(" EVENT TX_OK"))
        fun withRx(value:String)=rows.mapIndexed{i,row->if(i==index)value else row}.joinToString("\n",postfix="\n")
        assertUnsafe(log.removeSuffix("\n"))
        assertUnsafe(rows.dropLast(1).joinToString("\n",postfix="\n"))
        assertUnsafe(log.replace(end,end.replace(" END FAILED"," END SPP_CONNECTED")))
        assertUnsafe(withRx(rx.replace("2A 32 35","ZZ 32 35")))
        assertUnsafe(withRx(rx.replace("2A 32 35","00 32 35")))
        assertUnsafe(withRx(rx.replace("2A 32 35","41 32 35")))
        assertUnsafe(withRx(rx.replace("2A 32 35","2A 0D 35")))
        assertUnsafe(log+"9999 EVENT EXTRA\n")
        assertUnsafe(rows.filterIndexed{i,_->i!=index-1}.joinToString("\n",postfix="\n"))
    }
    @Test fun failedSecondBlockPreservesClosedFirstBlock(){exercise("FAILED")}
    @Test fun cancelledSecondBlockPreservesClosedFirstBlock(){exercise("CANCELLED")}
}
