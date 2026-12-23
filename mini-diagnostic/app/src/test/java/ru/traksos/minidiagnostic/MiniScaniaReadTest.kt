package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniScaniaReadTest {
    private class Port:ScaniaS6.Link {
        var address=""
        var closeFailure=""
        var identityRefusal=""
        var disconnect=""
        var noCodes=false
        val replies=mutableMapOf<String,String>()
        val opened=mutableListOf<String>()
        val requested=mutableListOf<String>()
        override fun ask(cmd:String):String=when{
            cmd.startsWith("*66A_") -> {
                check(address.isEmpty())
                address=cmd.substring(15,17)
                opened.add(address)
                "*256"
            }
            cmd=="*203" -> if(address.isEmpty())"*0 2400" else "*1 2400"
            cmd=="*20A" -> "*CDP+"
            cmd=="*200" -> "*123456"
            cmd=="*201" -> "*3201"
            cmd=="*60b" -> "*128"
            cmd=="*60bc" -> "*121"
            cmd=="*608_1A_80" -> when(address){
                identityRefusal -> "*! 0x02"
                disconnect -> throw java.io.IOException()
                else -> "*90 128 65 66 67 68"
            }
            cmd=="*608_17_FF_FF" -> {
                requested.add(address)
                replies[address] ?: if(noCodes)"*87 0" else "*87 1 16 10 231 1 32 9 10 12 88 41"
            }
            cmd=="*607" -> if(address==closeFailure)"*!" else {address="";"*1"}
            else -> error(cmd)
        }
    }

    @Test fun missingCloseNeverConfirmsAnEmptyListAndKeepsPriorResults(){
        for(empty in listOf(false,true)){
            val events=mutableListOf<String>()
            val port=Port().apply{noCodes=empty;closeFailure="0B"}
            val scan=MiniScanState()
            scan.begin(null,true)
            val reply=MiniScaniaRead.read(null,port,{events.add(it)},scan::updateScania)
            assertEquals(MiniBenchOutcome.FAILED,reply.outcome)
            assertEquals(listOf("00","0B"),port.opened)
            assertEquals(reply.blocks,scan.rows)
            assertTrue(scan.rows.first().complete)
            val last=scan.rows.last()
            assertFalse(last.complete)
            assertFalse("Ошибок нет" in last.summary)
            assertFalse("S6_0B_ZERO_DTC" in events)
            if(empty)assertTrue("S6_00_ZERO_DTC" in events)
            else assertEquals(listOf("Код 4106\nЗапись HEX 10 0A E7 01 20 09 0A 0C 58 29"),last.codes)
            scan.accept(reply,null)
            assertEquals(reply.blocks,scan.rows)
        }
    }

    @Test fun disconnectShowsCurrentAddressAndNoFurtherRequests(){
        val scan=MiniScanState()
        scan.begin(null,true)
        val port=Port().apply{disconnect="17"}
        val result=MiniScaniaRead.read(null,port,{},scan::updateScania)
        assertEquals(listOf("00","0B"),port.requested)
        assertEquals(2,scan.rows.count{it.complete})
        assertFalse(scan.rows.last().responded)
        assertEquals("S6_17",scan.rows.last().id)
        assertTrue("Не опрашивались · 24" in result.message)
        scan.running=false
        scan.updateScania(MiniScanBlock("S6_17","ЭБУ",emptyList(),true),"late")
        assertFalse(scan.rows.last().complete)
    }

    @Test fun rejectedIdentityIsLocalAndRetryPreservesOtherRows(){
        val scan=MiniScanState()
        scan.begin(null,true)
        val port=Port().apply{identityRefusal="00"}
        val all=MiniScaniaRead.read(null,port,{},scan::updateScania)
        assertEquals(27,all.blocks.size)
        assertFalse("00" in port.requested)
        assertEquals(26,port.requested.size)
        assertFalse(all.blocks.first().complete)
        assertTrue(all.blocks.last().complete)
        scan.accept(all,null)
        scan.begin(null,false)
        val single=Port()
        val retry=MiniScaniaRead.read("00",single,{},scan::updateScania)
        scan.accept(retry,null)
        assertEquals(listOf("00"),single.opened)
        assertEquals(27,scan.rows.count{it.complete})
        assertEquals(27,scan.rows.distinctBy{it.id}.size)
    }

    @Test fun wholeVehicleKeepsRecordsLocalWithoutAdditionalRequests(){
        val port=Port().apply{
            noCodes=true
            replies["00"]="*87 2 16 10 231 1 32 9 10 12 88 41 16 12 231 1 32 9 10 12 88 41"
            identityRefusal="0B"
            replies["17"]="*87 1 2 64 1 2 3 4 5 6 7 8"
            replies["30"]="*87 1 2 64 1 2 3 4 5 6 7"
            replies["27"]="*87 1 2 169 255 0 0 0 0 0 0 0"
        }
        val events=mutableListOf<String>()
        val report=MiniScaniaRead.read(null,port,{events.add(it)}){_,_->}
        val byId=report.blocks.associateBy{it.id}
        assertEquals(27,byId.size)
        assertEquals(port.opened.filterNot{it=="0B"},port.requested)
        assertEquals(listOf("Код 4106\nЗапись HEX 10 0A E7 01 20 09 0A 0C 58 29",
            "Код 4108\nЗапись HEX 10 0C E7 01 20 09 0A 0C 58 29"),byId.getValue("S6_00").codes)
        for(id in listOf("S6_0B","S6_30")){
            val row=byId.getValue(id)
            assertFalse(row.complete)
            assertTrue(row.codes.isEmpty())
            assertFalse(id+"_ZERO_DTC" in events)
        }
        assertEquals("Код 576\nЗапись HEX 02 40 01 02 03 04 05 06 07 08",byId.getValue("S6_17").codes.single())
        assertTrue(byId.getValue("S6_2F").complete)
        assertTrue(byId.getValue("S6_2F").codes.isEmpty())
        assertTrue("S6_2F_ZERO_DTC" in events)
        assertTrue("S6_00_DTC_4108" in events)
        assertTrue("S6_27_DTC_681" in events)
        assertEquals("Код 681\nЗапись HEX 02 A9 FF 00 00 00 00 00 00 00",byId.getValue("S6_27").codes.single())
        assertTrue("S6_PARTIAL" in events)
    }
}
