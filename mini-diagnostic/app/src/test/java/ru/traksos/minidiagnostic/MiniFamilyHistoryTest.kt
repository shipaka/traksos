package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFamilyHistoryTest {
    private class Log(mode:String){
        val data=StringBuilder("START UTC_EPOCH_MS=1 MODE=$mode\n1 EVENT SPP_CONNECTED\n")
        // Match the actual AutocomLocalJournal.Session.bytes writer (uppercase HEX).
        private fun hex(s:String)=s.toByteArray(Charsets.UTF_8).joinToString(" "){(it.toInt() and 255).toString(16).padStart(2,'0').uppercase()}
        fun pair(cmd:String,reply:String):String{
            data.append("2 TX_ATTEMPT "+hex(cmd+"\r")+"\n2 EVENT TX_OK\n")
            if(reply.isNotEmpty())data.append("2 RX "+hex(reply)+"\n")
            data.append("2 RX "+hex("\r")+"\n")
            return reply
        }
        fun done(state:String="SPP_CONNECTED")=data.toString()+"3 END $state | SELECTED Выбор машины\n"
    }
    private fun metadata(cmd:String)=when(cmd){
        "*20A" -> "*CDP+"
        "*200" -> "*123456"
        "*201" -> "*3201"
        "*60b" -> "*128"
        "*60bc" -> "*121"
        else -> error(cmd)
    }
    private fun scan(target:String?=null,counts:Map<String,Int>?=null):Log{
        val log=Log("scaniaS6")
        if(target!=null)log.data.append("1 EVENT S6_TARGET_"+target+"\n")
        var addr=""
        ScaniaS6.scan(target,{cmd->
            val result=when{
                cmd.startsWith("*66A_") -> { addr=cmd.substring(15,17); "*256" }
                cmd=="*607" -> {addr="";"*1"}
                cmd=="*203" -> if(addr.isEmpty())"*0 2400" else "*1 2400"
                cmd=="*608_1A_80" -> if(counts!=null && addr !in counts)"*255" else "*90 128 65 66 67 68"
                cmd=="*608_17_FF_FF" && counts!=null -> {
                    val n=counts.getValue(addr)
                    "*87 $n"+(1..n).joinToString(""){" 0 $it 0 0 0 0 0 0 0 0"}
                }
                cmd=="*608_17_FF_FF" -> if(addr=="00")"*87 1 16 10 231 1 32 9 10 12 88 41" else "*87 0"
                else -> metadata(cmd)
            }
            log.pair(cmd,result)
        }){_,_,_,_->}
        return log
    }
    private fun trailer(reply:String,info:Boolean=false):Log{
        val log=Log("knorrTebs")
        if(info)log.data.append("1 EVENT KNORR_IDENTIFY_ONLY\n")
        var active=false
        KnorrRead.read({cmd->
            val response=when{
                cmd=="*203" -> if(active)"*1 2400" else "*0 2400"
                cmd.startsWith("*66C_") || cmd=="*606_T" -> "*2"
                cmd.startsWith("*605_K_") -> "*100"
                cmd=="*605_E_FA" -> "*250"
                cmd=="*605_P_FF" -> "*255"
                cmd=="*608_22_00_00" -> "*98 0 0 9 2 17 10"
                cmd=="*607_82" -> "*1"
                cmd=="*608_10_01" -> {active=true;"*80 1 255 255 255 255 255"}
                cmd=="*606_1_A1_01" -> reply
                cmd=="*606_1_A1_02" -> "*225 255 255 255 255 255 255"
                else -> metadata(cmd)
            }
            log.pair(cmd,response)
        },mutableListOf(),{},null,info)
        return log
    }
    private fun text(log:String)=BluetoothReadingReview.rows(log).joinToString("\n")
    @Test fun scaniaCompletedTransportDoesNotImplyAllListsWereRead(){
        // Synthetic payloads. Only the distribution mirrors the documented field case.
        val counts=mapOf("00" to 9,"0B" to 13,"17" to 2,"2F" to 1,
            "30" to 0,"1E" to 5,"27" to 3,"19" to 6)
        val log=scan(counts=counts).done()
        val archive=MiniFamilyHistory.scania(log)!!
        assertTrue(archive.fullyReplayed)
        assertEquals(19,archive.adapterNoData)
        val rows=BluetoothReadingReview.rows(log)
        val title=rows.first()
        assertTrue("Результаты опроса" in title && "прочитано блоков 8" in title)
        assertTrue("Адресов в опросе · 27" in title)
        assertFalse("Частичное чтение" in title || "8 из 27" in title || "8 / 27" in title)
        val saved=requireNotNull(miniSavedReading(log).saved)
        assertEquals("Результаты опроса",saved.summary)
        assertFalse(saved.partial)
        assertEquals(27,saved.items.size)
        assertEquals(8,saved.blocks.count{it.listRead})
        assertEquals(39,saved.blocks.sumOf{it.codes.size})
        assertEquals(19,saved.items.count{it.noAnswer})
        assertTrue("записей DTC 39" in title && "пустых списков 1" in title)
        assertFalse("Обмен завершён" in title)
        assertEquals(1,rows.count{"Получен пустой список" in it})
        assertTrue(rows.any{"адресов 19" in it && "не ноль ошибок" in it})
        assertEquals(rows,BluetoothReadingReview.rows(log.replace("3 END ","2 EVENT S6_COMPLETE\n3 END ")))
        val broken=log.dropLast(1)
        assertFalse("прочитано блоков 8" in text(broken))
        assertEquals("Сеанс записан не полностью",miniSavedReading(broken).saved?.summary)
        assertTrue("Обмен завершён" in text(scan().done()))
    }
    @Test fun scaniaNoDataIsNotAnEmptyOrCompletedScan(){
        val body=text(scan("00",emptyMap()).done("SPP_NO_ECU_DATA"))
        assertTrue("Списки DTC не получены" in body && "прочитано блоков 0" in body)
        assertTrue("Адресов в опросе · 1" in body)
        assertFalse("0 из 1" in body)
        assertFalse("Обмен завершён" in body || "пустой список" in body || "записей DTC 0" in body)
    }
    @Test fun scaniaRetainsCodesButDoesNotClaimZeroOnInterruption(){
        val log=scan()
        val ok=text(log.done())
        assertTrue(ok.startsWith("Scania"))
        assertTrue("Код 4106" in ok && "пустой список" in ok && "Выбор машины" in ok)
        for(broken in listOf(log.data.toString(),log.done("FAILED"),log.done("CANCELLED"),log.done()+"4 EVENT TX_OK\n")){
            val result=text(broken)
            assertTrue("Код 4106" in result && "частичные" in result)
            assertFalse("пустой список" in result)
        }
        assertFalse("Код 4106" in text(log.done().replaceFirst("2 EVENT TX_OK\n","")))
    }
    @Test fun identityDoesNotMeanEmpty(){
        val log=trailer("",true)
        val result=text(log.done())
        assertTrue("09 02 11 0A" in result && "Ошибки не запрашивались" in result)
        assertFalse("без записей" in result)
        assertFalse("Ошибки не запрашивались" in text(log.done("FAILED")))
    }
    @Test fun knorrSeparatesRefusalValuesAndEmpty(){
        val end=trailer("*225 255 255 255 255 255 255")
        assertTrue("без записей" in text(end.done()))
        assertFalse("без записей" in text(end.done("FAILED")))
        assertTrue("Отказ" in text(trailer("*127 161 51").done("FAILED")))
        val one=trailer("*225 254 198 12 143 0 255 225 1 198 12 2 1 255")
        assertTrue("143" in text(one.done()))
        assertTrue("143" in text(one.done("CANCELLED")))
    }
    @Test fun scopedReadCanReachBrakesWithoutOpeningEngine(){
        val log=scan("0B").done()
        val rows=BluetoothReadingReview.rows(log)
        assertEquals(2,rows.size)
        assertTrue("Обмен завершён" in rows.first())
        assertTrue("ЭБУ 0B" in rows.last() && "пустой список" in rows.last())
        assertFalse("пустой список" in text(log.replace("S6_TARGET_0B","S6_TARGET_00")))
        assertFalse("пустой список" in text(log.replace("S6_TARGET_0B","S6_TARGET_FF")))
        assertEquals(27,ScaniaS6.addresses().distinct().size)
        for(address in ScaniaS6.addresses()){
            assertTrue(ScaniaS6.candidateTitle(address).endsWith(address))
            assertEquals(2,BluetoothReadingReview.rows(scan(address).done()).size)
        }
    }
    @Test fun newScaniaStructuredContextSurvivesMissingTerminalWithoutChangingReplay() {
        val vehicle=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Scania",listOf("G")),"G",2011,null)!!
        fun tagged(log:String,target:String?):String {
            val tags=vehicle.scaniaJournalEvents(target).joinToString(""){"0 EVENT $it\n"}
            return log.replaceFirst("1 EVENT SPP_CONNECTED\n",tags+"1 EVENT SPP_CONNECTED\n")
        }
        val original=scan("00")
        val clean=original.done()
        val withTags=tagged(clean,"00")
        val before=MiniFamilyHistory.scania(clean)!!
        val after=MiniFamilyHistory.scania(withTags)!!
        assertEquals(before.blocks,after.blocks)
        assertEquals(before.clean,after.clean)
        assertEquals(before.adapterNoData,after.adapterNoData)
        assertEquals("Scania · G · 2011 · ЭБУ 00",after.vehicle)
        val torn=tagged(original.data.toString(),"00")
        val archive=MiniFamilyHistory.scania(torn)!!
        assertFalse(archive.clean)
        assertEquals("Scania · G · 2011 · ЭБУ 00",archive.vehicle)
        val shown=text(torn)
        assertTrue("Выбор · Scania · G · 2011 · ЭБУ 00" in shown)
        assertTrue("Код 4106" in shown && "частичные" in shown)
        assertFalse("пустой список" in shown)
        // A contradictory operator target is not a new replay address or
        // source of ECU identity. Wire replay still follows S6_TARGET_00.
        val changed=tagged(clean,"0B")
        assertEquals(before.blocks,MiniFamilyHistory.scania(changed)!!.blocks)
        val damaged=withTags.replace("SEL_ECU_S6_00","SEL_ECU_S6_FF")
        assertEquals("",MiniFamilyHistory.scania(damaged)!!.vehicle)
        assertEquals(before.blocks,MiniFamilyHistory.scania(damaged)!!.blocks)
        assertTrue("Выбор машины" in text(clean))
    }

    private fun shiftReply(log:String,command:String,delta:Long,fromTxOk:Boolean=false,fromFinalRx:Boolean=false):String{
        val rows=log.removeSuffix("\n").lines().toMutableList()
        val hex=(command+"\r").toByteArray(Charsets.US_ASCII)
            .joinToString(" "){(it.toInt() and 255).toString(16).uppercase().padStart(2,'0')}
        val tx=rows.indexOfLast{it.endsWith("TX_ATTEMPT "+hex)}
        check(tx>=0 && rows[tx+1].endsWith("EVENT TX_OK"))
        // Fixtures deliberately split the complete response and CR into two rows.
        val start=tx+if(fromTxOk)1 else if(fromFinalRx)3 else 2
        check(rows[start].contains(if(fromTxOk)" EVENT TX_OK" else " RX "))
        for(i in start until rows.size){
            val time=rows[i].substringBefore(' ').toLong()
            rows[i]=(time+delta).toString()+" "+rows[i].substringAfter(' ')
        }
        return rows.joinToString("\n",postfix="\n")
    }

    @Test fun knorrReplayDoesNotPromoteLateListOrLateCloseButKeepsTimelyObservedRecords(){
        // Existing pricep1-shaped observed value 143; not a new decoded DTC.
        val fixture=trailer("*225 254 198 12 143 0 255 225 1 198 12 2 1 255").done()
        val control=text(fixture)
        assertTrue("Обмен завершён" in control && "Значения записей без расшифровки · 143" in control)
        for(timely in listOf(
            shiftReply(fixture,"*606_1_A1_01",4999),
            shiftReply(fixture,"*606_1_A1_01",6000,fromTxOk=true)
        )){
            assertEquals(control,text(timely))
        }
        for(late in listOf(
            shiftReply(fixture,"*606_1_A1_01",5000),
            shiftReply(fixture,"*606_1_A1_01",6000),
            shiftReply(fixture,"*606_1_A1_01",5000,fromFinalRx=true)
        )){
            val result=text(late)
            assertFalse("Обмен завершён" in result)
            assertFalse("Значения записей без расшифровки · 143" in result)
            assertFalse("без записей" in result)
            assertTrue("Полный список не подтверждён" in result)
        }
        val close=text(shiftReply(fixture,"*607_82",6000))
        assertTrue("Значения записей без расшифровки · 143" in close)
        assertTrue("Полный список не подтверждён" in close)
        assertFalse("Обмен завершён" in close)
        val empty=trailer("*225 255 255 255 255 255 255").done()
        assertFalse("без записей" in text(shiftReply(empty,"*607_82",6000)))
    }

    @Test fun r16WaitsLongerOnlyForScaniaEcuReplies(){
        val fixture=scan("00").done().replace("1 EVENT S6_TARGET_00","1 EVENT S6_PASS_TRUCK\n1 EVENT S6_TARGET_00")
        val valid=MiniFamilyHistory.scania(shiftReply(fixture,"*608_17_FF_FF",11999))!!
        assertTrue(valid.fullyReplayed && valid.blocks.single().complete)
        assertTrue(valid.blocks.single().codes.single().contains("4106"))
        for(late in listOf(shiftReply(fixture,"*608_17_FF_FF",12000),
            shiftReply(fixture,"*608_17_FF_FF",12000,fromFinalRx=true),
            shiftReply(fixture,"*607",5000))){
            assertFalse(MiniFamilyHistory.scania(late)!!.fullyReplayed)
        }
    }

    @Test fun scaniaReplayWindowUsesConfirmedSendAndNeverConfirmsLateEmptyOrClose(){
        val fixture=scan("00").done()
        val control=text(fixture)
        assertTrue("Обмен завершён" in control && "Код 4106" in control)
        for(timely in listOf(
            shiftReply(fixture,"*608_17_FF_FF",4999),
            shiftReply(fixture,"*608_17_FF_FF",6000,fromTxOk=true)
        ))assertEquals(control,text(timely))
        for(late in listOf(
            shiftReply(fixture,"*608_17_FF_FF",5000),
            shiftReply(fixture,"*608_17_FF_FF",6000),
            shiftReply(fixture,"*608_17_FF_FF",5000,fromFinalRx=true)
        )){
            val result=text(late)
            assertFalse("Код 4106" in result)
            assertFalse("Обмен завершён" in result)
            assertFalse("пустой список" in result)
        }
        val close=text(shiftReply(fixture,"*607",6000))
        assertTrue("Код 4106" in close && "частичные" in close)
        assertFalse("Обмен завершён" in close)
        val empty=scan("0B").done()
        val noClose=text(shiftReply(empty,"*607",6000))
        assertFalse("пустой список" in noClose || "Обмен завершён" in noClose)
    }

    @Test fun unknownAddressNeverSendsAnyCommand(){
        var sent=false
        try{
            ScaniaS6.scan("FF",{sent=true;"*!"}){_,_,_,_->}
            fail()
        }catch(_:IllegalArgumentException){}
        assertFalse(sent)
    }
    @Test fun confirmedPayloadSurvivesDisconnectBeforeClosingCommand(){
        val full=scan("00").done()
        val partial=full.substringBeforeLast("2 TX_ATTEMPT")+"3 EVENT SPP_DISCONNECTED\n"
        val result=text(partial)
        assertTrue("Код 4106" in result && "частичные" in result)
        assertFalse("пустой список" in result)
    }
    @Test fun noZeroFromEventAlone(){
        val fake=Log("scaniaS6")
        fake.data.append("2 EVENT S6_00_ZERO_DTC\n")
        assertFalse("пустой список" in text(fake.done()))
    }
    @Test fun exportModesAreRecognized(){
        for(log in listOf(scan(),trailer("*225 255 255 255 255 255 255"))){
            val rows=log.done().trimEnd().lines()
            val stats=AutocomJournalStats.parse(rows.asSequence())
            assertNotNull(stats)
            val parsed=stats!!
            val expectedRx=rows.filter{" RX " in it}.sumOf{it.substringAfter(" RX ").split(' ').size.toLong()}
            val expectedTx=rows.filter{" TX_ATTEMPT " in it}.sumOf{it.substringAfter(" TX_ATTEMPT ").split(' ').size.toLong()}
            assertTrue(expectedRx>0 && expectedTx>0)
            assertEquals(expectedRx,parsed.capturedRxBytes)
            assertEquals(expectedTx,parsed.attemptedTxBytes)
            assertFalse(AutocomJournalStats(listOf(parsed),1,0,0).csv().contains("SELECTED"))
            val wrapped="TRAKSOS AUTOCOM JOURNAL v1\n--- SESSION 00000000-0000-0000-0000-000000000001.log ---\n"+log.done()
            var chunks=0
            MiniSppArchive.read(wrapped.byteInputStream(),{}){_,_,_,_,_->chunks++}
            assertTrue(chunks>0)
            assertEquals(1,AutocomFieldJournalReview.review(wrapped.byteInputStream()).skipped)
        }
    }
}
