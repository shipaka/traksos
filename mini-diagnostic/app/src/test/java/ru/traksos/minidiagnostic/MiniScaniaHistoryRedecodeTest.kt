package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class MiniScaniaHistoryRedecodeTest {
    @Rule @JvmField val folder=TemporaryFolder()
    private fun identity(size:Int,vararg fields:Pair<Int,String>):String{
        val b=ByteArray(size){32}
        fields.forEach{(offset,value)->value.toByteArray(Charsets.US_ASCII).copyInto(b,offset)}
        return "*90 128 "+b.joinToString(" "){(it.toInt() and 255).toString()}
    }
    private val ems=identity(360,9 to "PRIVATE_SERIAL_TOKEN",121 to "EMS S6",129 to "DC1224 ",179 to "HPI ")
    private val cuv=identity(130,0 to "1943668",24 to "Hella",91 to "CUV 1.00")
    private fun capture(addr:String,identity:String,reply:String,terminal:String="SPP_CONNECTED",lostClose:Boolean=false):Pair<AutocomLocalJournal,String> {
        val journal=AutocomLocalJournal(folder.newFolder())
        var time=0L
        val s=journal.begin("scaniaS6",1234567L){time++}
        s.networkSelection("PRIVATE_ALIAS_TOKEN")
        s.event("SPP_CONNECTED");s.event("S6_TARGET_"+addr)
        var opened=false
        fun pair(cmd:String,answer:String){
            s.bytes("TX_ATTEMPT",(cmd+"\r").toByteArray())
            s.event("TX_OK")
            s.bytes("RX",answer.toByteArray());s.bytes("RX",byteArrayOf(13))
        }
        runCatching{
            ScaniaS6.scan(addr,{cmd->
                if(cmd=="*607" && lostClose){
                    s.bytes("TX_ATTEMPT",(cmd+"\r").toByteArray());s.event("TX_OK")
                    throw IllegalStateException("synthetic disconnect")
                }
                val answer=when {
                    cmd.startsWith("*66A_")-> {opened=true;"*256"}
                    cmd=="*203"->if(opened)"*1 2400" else "*0 2400"
                    cmd=="*20A"->"*CDP+"
                    cmd=="*200"->"*123456"
                    cmd=="*201"->"*3201"
                    cmd=="*60b"->"*128"
                    cmd=="*60bc"->"*121"
                    cmd=="*608_1A_80"->identity
                    cmd=="*608_17_FF_FF"->reply
                    cmd=="*607"->"*1"
                    else->error(cmd)
                }
                pair(cmd,answer)
                answer
            }){_,_,_,_->}
        }.onFailure{if(!lostClose)throw it}
        assertTrue(journal.end(s,terminal,"FAKE_END_CODE_9999"))
        return journal to journal.readingFiles().single().readText()
    }
    private fun view(text:String)=BluetoothReadingReview.rows(text).joinToString("\n")
    private fun exported(j:AutocomLocalJournal)=ByteArrayOutputStream().also{j.exportCompletedTo(it)}.toByteArray()
    @Test fun archiveAndImportedExportRecomputeCurrentScopeWithoutRewritingRaw(){
        val (j,log)=capture("00",ems,"*87 2 34 0 1 2 3 4 5 6 7 8 22 25 0 0 0 0 0 0 0 0")
        val before=exported(j)
        val rows=view(log)
        assertTrue(rows.contains("Неоднозначная расшифровка"))
        assertTrue(rows.contains("датчика NOx"));assertTrue(rows.contains("Датчик давления наддува"))
        assertTrue(rows.contains("Код 5657"))
        assertTrue(rows.contains("Справочно: версия ЭБУ не подтверждена"))
        assertTrue(rows.contains("Запись HEX 22 00 01 02 03 04 05 06 07 08"))
        assertFalse(rows.contains("PRIVATE_SERIAL_TOKEN"))
        assertTrue(rows.contains("Активность ошибки не установлена"))
        val imported=UsbParameterArchive.parse(before.inputStream()).faults.joinToString("\n")
        assertTrue(imported.contains("Неоднозначная расшифровка"))
        assertFalse(imported.contains("PRIVATE_ALIAS_TOKEN"))
        val out=ByteArrayOutputStream();MiniScaniaHistoryExport.write(out,j.readingFiles().asReversed())
        val csv=out.toString("UTF-8")
        assertTrue(csv.contains("\"8704\",\"COMPLETE_LIST\",\"AMBIGUOUS\",\"UNKNOWN\""))
        assertTrue(csv.contains("\"5657\",\"COMPLETE_LIST\",\"VERSION_UNCONFIRMED\",\"UNKNOWN\""))
        for(private in listOf("PRIVATE_ALIAS_TOKEN","PRIVATE_SERIAL_TOKEN","FAKE_END_CODE_9999","1234567",j.readingFiles().single().name,"Запись HEX","22 00 01 02"))assertFalse(private,csv.contains(private))
        assertArrayEquals(before,exported(j))
    }
    @Test fun noScopePromotionForUnknownIdentityOrMissingCloseOrTruncatedFile(){
        val noMatch=capture("1E",identity(130,0 to "1943669",24 to "Hella",91 to "CUV 1.00"),"*87 1 0 23 0 0 0 0 0 0 0 0").second
        assertTrue(view(noMatch).contains("Код 23"));assertTrue(view(noMatch).contains("Расшифровка отсутствует"))
        assertFalse(view(noMatch).contains("стояночных огней"))
        val (j,partial)=capture("1E",cuv,"*87 1 0 23 0 0 0 0 0 0 0 0","FAILED",lostClose=true)
        assertTrue(view(partial).contains("Код 23"));assertFalse(view(partial).contains("стояночных огней"))
        assertFalse(view(partial).contains("пустой список"))
        val csv=MiniScaniaHistoryExport.render(1,partial).joinToString("")
        assertTrue(csv.contains("\"PARTIAL\",\"UNRESOLVED\",\"UNKNOWN\""))
        val (_,full)=capture("1E",cuv,"*87 1 0 23 0 0 0 0 0 0 0 0")
        assertTrue(view(full).contains("стояночных огней"))
        val truncated=full.dropLast(1)
        assertTrue(view(truncated).contains("Код 23"));assertFalse(view(truncated).contains("стояночных огней"))
        assertFalse(view(full.replaceFirst(Regex("[0-9]+ EVENT TX_OK\n"),"")).contains("Код 23"))
        val empty=capture("1E",cuv,"*87 0").second
        assertTrue(view(empty).contains("пустой список"))
        assertFalse(view(empty.dropLast(1)).contains("пустой список"))
        val marker=capture("1E",cuv,"*255","SPP_NO_ECU_DATA").second
        assertTrue(view(marker).contains("это не ноль ошибок"))
        assertFalse(view(marker).contains("пустой список"))
        assertTrue(MiniScaniaHistoryExport.render(1,marker).joinToString("").contains("NO_ECU_DATA"))
        assertFalse(MiniScaniaHistoryExport.render(1,marker).joinToString("").contains("EMPTY_LIST_CONFIRMED"))
        assertTrue(MiniScaniaHistoryExport.render(1,empty).joinToString("").contains("EMPTY_LIST_CONFIRMED"))
        assertFalse(MiniScaniaHistoryExport.render(1,empty.dropLast(1)).joinToString("").contains("EMPTY_LIST_CONFIRMED"))
        assertTrue(j.readingFiles().single().readText()==partial)
    }
    @Test fun closedEmptyBlockInPartialSessionIsNotUnreadOrWholeVehicleAllClear(){
        for(terminal in listOf("FAILED","CANCELLED")){
            val journal=AutocomLocalJournal(folder.newFolder())
            var time=0L
            val s=journal.begin("scaniaS6",1234567L){time++}
            s.event("SPP_CONNECTED")
            var opened=false
            var address=""
            val live=MiniScaniaRead.read(null,{cmd->
                s.bytes("TX_ATTEMPT",(cmd+"\r").toByteArray())
                s.event("TX_OK")
                if(cmd.startsWith("*66A_1_250_18DA17")){
                    s.bytes("RX","*25".toByteArray())
                    throw java.io.IOException("synthetic disconnect")
                }
                val answer=when {
                    cmd.startsWith("*66A_")-> {opened=true;address=if(cmd.contains("18DA00"))"00" else "0B";"*256"}
                    cmd=="*203"->if(opened)"*1 2400" else "*0 2400"
                    cmd=="*20A"->"*CDP+"
                    cmd=="*200"->"*123456"
                    cmd=="*201"->"*3201"
                    cmd=="*60b"->"*128"
                    cmd=="*60bc"->"*121"
                    cmd=="*608_1A_80"->if(address=="00")ems else "*255"
                    cmd=="*608_17_FF_FF"->"*87 0"
                    cmd=="*607"->{opened=false;"*1"}
                    else->error(cmd)
                }
                s.bytes("RX",answer.toByteArray());s.bytes("RX",byteArrayOf(13))
                answer
            },s::event){_,_->}
            assertTrue(live.blocks.first{it.id=="S6_00"}.complete)
            assertTrue(live.blocks.first{it.id=="S6_00"}.responded)
            assertTrue(live.blocks.first{it.id=="S6_00"}.codes.isEmpty())
            assertFalse(live.blocks.first{it.id=="S6_0B"}.complete)
            assertFalse(live.blocks.first{it.id=="S6_17"}.complete)
            assertTrue(journal.end(s,terminal,"Interrupted next block"))
            val file=journal.readingFiles().single()
            val original=file.readBytes()
            val log=original.toString(Charsets.UTF_8)
            val a=MiniFamilyHistory.scania(log)!!
            assertTrue(a.safeScope);assertFalse(a.clean);assertFalse(a.fullyReplayed)
            assertEquals(terminal,a.terminal)
            val technical=MiniFamilyHistory.rows(log)
            assertTrue(technical.first().contains("данные частичные"))
            assertEquals(1,technical.count{it.endsWith(miniClosedEmpty)})
            val saved=requireNotNull(miniSavedReading(log).saved)
            assertTrue(saved.partial)
            // Preparation of the next ECU is not a failed answer.
            assertEquals(listOf("S6_00","S6_0B"),saved.blocks.map{it.id})
            assertEquals(miniClosedEmpty,saved.blocks.first().readNote)
            assertTrue(saved.blocks.first().listRead)
            assertEquals(MiniBlockPhase.NO_DATA,saved.items.single{it.id=="S6_0B"}.phase)
            val csv=MiniScaniaHistoryExport.render(1,log).joinToString("")
            assertTrue(csv.contains("\"00\",\"\",\"CLOSED_EMPTY_BLOCK_PARTIAL_SESSION\",\"\",\"UNKNOWN\""))
            assertTrue(csv.contains("Observed empty list for this closed block only; overall scan incomplete."))
            assertTrue(csv.contains("\"0B\",\"\",\"NO_ECU_DATA\",\"\",\"UNKNOWN\""))
            assertTrue(csv.contains("\"17\",\"\",\"LIST_UNREAD\",\"\",\"UNKNOWN\""))
            assertFalse(csv.contains("EMPTY_LIST_CONFIRMED"))
            assertFalse(csv.contains("COMPLETE_LIST"))
            for(damaged in listOf(log.dropLast(1),log.replace(" END $terminal"," END SPP_CONNECTED"))){
                assertFalse(MiniFamilyHistory.rows(damaged).any{it.endsWith(miniClosedEmpty)})
                val unsafe=MiniScaniaHistoryExport.render(1,damaged).joinToString("")
                assertFalse(unsafe.contains("CLOSED_EMPTY_BLOCK_PARTIAL_SESSION"))
                assertFalse(unsafe.contains("EMPTY_LIST_CONFIRMED"))
            }
            assertArrayEquals(original,file.readBytes())
        }
    }

    @Test fun oneConfirmedListIsSearchableWithoutAddingTheOtherTwentySixTargets(){
        val (journal,log)=capture("00",ems,"*87 2 34 0 1 2 3 4 5 6 7 8 22 25 0 0 0 0 0 0 0 0")
        val before=exported(journal)
        val view=miniSavedReading(log)
        assertEquals(BluetoothReadingReview.rows(log),view.technical)
        val saved=requireNotNull(view.saved)
        assertFalse(saved.partial)
        assertEquals("Scania",saved.vehicle)
        val item=saved.items.single()
        assertEquals("S6_00",item.id)
        assertEquals(1,miniSavedHits(saved.items,"Код 5657").single().index)
        assertEquals("S6_00",miniSavedHits(saved.items,"двигатель").single().item.id)
        assertTrue(miniSavedHits(saved.items,"9999").isEmpty())
        assertTrue(miniSavedHits(saved.items,"HEX").isEmpty())
        assertTrue(miniSavedHits(saved.items,"PRIVATE").isEmpty())
        val row=saved.blocks.single()
        assertTrue(requireNotNull(miniDriverFault(row,0)).ambiguous)
        assertTrue(requireNotNull(miniDriverFault(row,1)).referenceOnly)
        assertArrayEquals(before,exported(journal))
    }

    @Test fun damagedRecordDoesNotGainAnIdentityOrEmptyResult(){
        val (_,log)=capture("1E",cuv,"*87 1 0 23 0 0 0 0 0 0 0 0")
        val row=requireNotNull(miniSavedReading(log.dropLast(1)).saved).blocks.single()
        assertFalse(row.complete)
        assertNull(row.oemReference)
        assertEquals("Код 23",requireNotNull(miniDriverFault(row,0)).code)
        assertFalse(requireNotNull(miniDriverFault(row,0)).referenceOnly)
        val empty=capture("1E",cuv,"*87 0").second
        assertTrue(requireNotNull(miniSavedReading(empty).saved).blocks.single().listRead)
        assertFalse(requireNotNull(miniSavedReading(empty.dropLast(1)).saved).blocks.single().listRead)
        assertNull(miniSavedReading(log+empty).saved)
        assertNull(miniSavedReading("START UTC_EPOCH_MS=1 MODE=scaniaS6\n1 EVENT SPP_CONNECTED\n2 END CANCELLED\n").saved)
    }

    @Test fun missingAnswerIsNotAnEmptyListAndSearchDoesNotMergeDuplicateCodes(){
        val identified=capture("1E",cuv,"*255","SPP_NO_ECU_DATA").second
        val incomplete=requireNotNull(miniSavedReading(identified).saved).items.single()
        assertEquals(MiniBlockPhase.INCOMPLETE,incomplete.phase)
        assertFalse(incomplete.noAnswer)
        val log=capture("1E","*255","*255","SPP_NO_ECU_DATA").second
        val saved=requireNotNull(miniSavedReading(log).saved)
        assertFalse(saved.blocks.single().listRead)
        assertTrue(saved.items.single().noAnswer)
        val rows=listOf(MiniScanBlock("S6_00","Двигатель",listOf("Код 42","Код 42"),true),
            MiniScanBlock("S6_0B","Тормоза",listOf("Код 42"),true))
        val hits=miniSavedHits(MiniSavedReading("Scania",rows,false).items,"42")
        assertEquals(listOf("S6_00" to 0,"S6_00" to 1,"S6_0B" to 0),hits.map{it.item.id to it.index})
    }
}
