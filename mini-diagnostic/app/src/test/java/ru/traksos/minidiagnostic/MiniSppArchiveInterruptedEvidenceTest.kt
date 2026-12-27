package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class MiniSppArchiveInterruptedEvidenceTest {
    @Rule @JvmField val folder=TemporaryFolder()
    private data class Fixture(val log:String,val block:MiniScanBlock)
    private data class Imported(val logs:List<String>,val report:String)
    private fun wrapper(log:String)="TRAKSOS AUTOCOM JOURNAL v1\n--- SESSION 00000000-0000-0000-0000-000000000001.log ---\n"+log

    /** Real journal writer and reader, synthetic replies. Interrupt the send
     * after TX_ATTEMPT but before TX_OK, as cancellation/write failure can. */
    private fun interrupted(command:String,terminal:String="FAILED",emptyList:Boolean=false):Fixture {
        val journal=AutocomLocalJournal(folder.newFolder())
        var time=0L
        val session=journal.begin("scaniaS6",1L){time++}
        session.event("SPP_CONNECTED")
        var opened=false
        val result=MiniScaniaRead.read("00",{cmd->
            session.bytes("TX_ATTEMPT",(cmd+"\r").toByteArray(Charsets.US_ASCII))
            if(cmd==command)throw java.io.IOException("synthetic unconfirmed send")
            session.event("TX_OK")
            val reply=when {
                cmd.startsWith("*66A_") -> {opened=true;"*256"}
                cmd=="*203" -> if(opened)"*1 2400" else "*0 2400"
                cmd=="*20A" -> "*CDP+"
                cmd=="*200" -> "*123456"
                cmd=="*201" -> "*3201"
                cmd=="*60b" -> "*128"
                cmd=="*60bc" -> "*121"
                cmd=="*608_1A_80" -> "*90 128 65 66 67 68"
                cmd=="*608_17_FF_FF" -> if(emptyList)"*87 0" else "*87 1 16 10 1 2 3 4 5 6 7 8"
                cmd=="*607" -> {opened=false;"*1"}
                else -> error(cmd)
            }
            session.bytes("RX",(reply+"\r").toByteArray(Charsets.US_ASCII))
            reply
        },session::event){_,_->}
        assertTrue(journal.end(session,terminal))
        val log=journal.readingFiles().single().readText()
        assertTrue(log.endsWith("\n"))
        assertFalse(log.substringAfterLast(" TX_ATTEMPT ").contains(" EVENT TX_OK"))
        return Fixture(log,result.blocks.single())
    }

    private fun imported(log:String):Imported {
        var emitted=0
        var addressed=0
        val logs=mutableListOf<String>()
        val report=MiniSppArchive.read(wrapper(log).byteInputStream(),{},
            {_,_->addressed++},{_,raw->logs.add(raw)}){_,_,_,_,_->emitted++}
        assertEquals("An unconfirmed send must not reach generic replay",0,emitted)
        assertEquals(0,addressed)
        return Imported(logs,report)
    }

    @Test fun failedOrCancelledUnconfirmedSendRetainsIdentityAndObservedList() {
        for(terminal in listOf("FAILED","CANCELLED")){
            for((command,emptyList) in listOf("*608_17_FF_FF" to false,"*607" to false,"*607" to true)){
                val fixture=interrupted(command,terminal,emptyList)
                val hasCodes=command=="*607" && !emptyList
                assertTrue(fixture.block.responded)
                assertFalse(fixture.block.complete)
                assertEquals(hasCodes,fixture.block.codes.isNotEmpty())
                val recovered=imported(fixture.log)
                assertEquals(listOf(fixture.log),recovered.logs)
                assertTrue("Последняя отправка не подтверждена" in recovered.report)
                assertTrue("Подключение SPP · 0" in recovered.report)
                assertTrue("CDP+ · 0 · с ответом 3201 · 0" in recovered.report)
                val archive=MiniFamilyHistory.scania(recovered.logs.single())!!
                val block=archive.blocks.single()
                assertTrue(archive.safeScope)
                assertFalse(archive.clean || archive.fullyReplayed)
                assertTrue(block.responded)
                assertFalse(block.complete)
                assertEquals(fixture.block.codes,block.codes)
                assertNull(archive.reference(block))
                val csv=MiniScaniaHistoryExport.render(1,fixture.log).joinToString("")
                assertFalse("EMPTY_LIST_CONFIRMED" in csv || "CLOSED_EMPTY_BLOCK_PARTIAL_SESSION" in csv || "COMPLETE_LIST" in csv)
                val parsed=UsbParameterArchive.parse(wrapper(fixture.log).byteInputStream())
                assertEquals(0,parsed.answers)
                assertTrue(parsed.faults.isNotEmpty())
                assertEquals(hasCodes,parsed.faults.any{"Код 4106" in it})
                assertFalse(parsed.faults.any{"Получен пустой список" in it || "Ошибок нет" in it})
                if(command=="*608_17_FF_FF")
                    assertTrue(parsed.faults.any{"Блок ответил на идентификацию" in it && "Чтение прервано" in it})
                if(emptyList)
                    assertTrue(parsed.faults.any{"Блок ответил · список не подтверждён полностью" in it})
            }
        }
    }

    @Test fun missingIdentityAndForgedEventsCannotCreateRecoveredEvidence() {
        val fixture=interrupted("*608_1A_80")
        assertFalse(fixture.block.responded)
        assertTrue(imported(fixture.log).logs.isEmpty())
        val rows=fixture.log.trimEnd('\n').lines()
        val last=rows.last()
        val time=last.substringBefore(' ')
        val forged=(rows.dropLast(1)+listOf(
            "$time EVENT S6_00_IDENTITY_ONLY",
            "$time EVENT S6_00_IDENTITY_RECEIVED",
            "$time EVENT S6_00_DTC_4106",
            "$time EVENT S6_00_ZERO_DTC",last
        )).joinToString("\n",postfix="\n")
        assertTrue(imported(forged).logs.isEmpty())
    }

    @Test fun unconfirmedRxAndMalformedOrUnfinishedJournalsStillRejectEvidence() {
        val log=interrupted("*607").log
        val rows=log.trimEnd('\n').lines()
        val pending=rows.indexOfLast{it.contains(" TX_ATTEMPT ")}
        val time=rows[pending].substringBefore(' ')
        val unexpectedRx=(rows.take(pending+1)+listOf("$time RX 2A 31 0D")+
            rows.drop(pending+1)).joinToString("\n",postfix="\n")
        val identityRx=rows.indexOfFirst{it.contains(" RX 2A 39 30 20 31 32 38 ")}
        assertTrue(identityRx>0)
        val malformed=rows.mapIndexed{i,row->
            if(i==identityRx)row.substringBefore(" RX ")+" RX ZZ" else row
        }.joinToString("\n",postfix="\n")
        val withoutConfirmedIdentity=rows.filterIndexed{i,_->i!=identityRx-1}
            .joinToString("\n",postfix="\n")
        assertTrue(rows[identityRx-1].endsWith(" EVENT TX_OK"))
        for(damaged in listOf(unexpectedRx,malformed,withoutConfirmedIdentity,
            log.dropLast(1),rows.dropLast(1).joinToString("\n",postfix="\n"),
            log.replace(" END FAILED"," END SPP_CONNECTED"))){
            assertTrue(imported(damaged).logs.isEmpty())
        }
    }
}
