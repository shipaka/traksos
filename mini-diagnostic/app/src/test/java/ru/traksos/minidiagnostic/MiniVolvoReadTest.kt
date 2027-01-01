package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.io.EOFException

class MiniVolvoReadTest {
    private fun truck(model:String="FH",year:Int=2019,make:String="Volvo")=
        requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private fun req(key:String,direct:Boolean=false):MiniVolvoRead.Request {
        val old=key.startsWith("J")
        return MiniVolvoRead.Request(if(old)truck("FH12",2005) else truck(),key,direct,
            d4=key=="J88" && !direct,detail=old && !direct)
    }
    private val frames by lazy {
        requireNotNull(javaClass.getResourceAsStream("/volvo_r16.txt")).bufferedReader().use { file->
            file.readText().trim().removePrefix("@").split("\n@").associate { row->
                row.substringBefore('\n').substringBefore(" OK") to row.lines().drop(1).map{it.split('\t')}
            }
        }
    }
    private fun replay(key:String,direct:Boolean=false,replace:String="",answer:String="",
                       firmware:String="3201"):MiniBenchResult {
        val request=req(key,direct)
        val rows=frames.getValue(key+if(direct)" direct" else " init")
        var cursor=0
        val events=mutableListOf<String>()
        val r=MiniVolvoRead.run(request,mapOf("128/PID/45/3" to "test"),{cmd,ms->
            assertTrue(ms in 5000L..10000L)
            val (tx,rx)=rows[cursor++]
            assertEquals(key,tx,cmd)
            when {
                replace==tx -> {
                    if(answer=="IO")throw EOFException()
                    if(tx!="*607" && answer=="*255" && tx!="*203")cursor=rows.size-2
                    answer
                }
                cmd=="*201" -> "*"+firmware
                else -> rx
            }
        },{events.add(it)},{assertFalse(it.contains("123456"))})
        if(replace.isEmpty() && firmware=="3201")assertEquals(key,rows.size,cursor)
        assertFalse(r.message.contains("123456"))
        assertTrue(events.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        return r
    }
    @Test fun accessibleFromTheOemPickerOnlyForTheRightModels(){
        val oem=MiniReadBranch.OEM
        val maker=MiniTruckPicker.candidates.single{it.maker=="Volvo"}
        assertTrue(miniCatalogMakeAvailable(oem,maker))
        for((model,year,n) in listOf(Triple("FH12",2005,21),Triple("FM12",1998,9),Triple("FM",2012,22),
            Triple("FE",2006,13),Triple("FE",2007,13),Triple("FM12",1999,1),Triple("FH",2019,0),Triple("FH4",2019,0))){
            assertTrue(model,model in maker.families)
            assertTrue(model,miniCatalogModelAvailable(oem,"Volvo",model))
            assertTrue(model,year in MiniReadModels.years("Volvo",model))
            assertTrue(model,miniCatalogYearAvailable(oem,"Volvo",model,year))
            val v=truck(model,year)
            val addresses=MiniVolvoRead.routes(v)
            val match=MiniVolvoRead.listed(v)
            assertEquals(model,n,match.size)
            assertTrue(addresses.isNotEmpty() && addresses.map{it.mid}.containsAll(match))
            assertFalse(MiniOemCoverageIndex.status("Volvo",model,year).canReadAll)
        }
        for((model,year) in listOf("FM12" to 2003,"FH4" to 2018,"FM" to 2011,"FE" to 2008,"FH12" to 1996)){
            assertFalse(MiniVolvoRead.offered("Volvo",model,year))
            assertTrue(MiniVolvoRead.routes(truck(model,year)).isEmpty())
        }
        assertFalse(MiniVolvoRead.offered("Volvo","VNL",2019))
        assertFalse(MiniVolvoRead.offered("Volvo","FH12",2025))
        assertFalse(MiniVolvoRead.offered("Volvo","FH Electric",2025))
    }
    @Test fun manualShortcutOnlyOpensTheExactVehicleAndReturnsToThePicker(){
        val nav=MiniDriverSearch()
        val v=truck("FH12",2005)
        assertFalse(nav.openVolvo(v,true,true))
        nav.catalog()
        assertFalse(nav.openVolvo(v,false,true))
        assertFalse(nav.openVolvo(v,true,false))
        assertFalse(nav.openVolvo(truck("FH12",2006),true,true))
        assertFalse(nav.openVolvo(v.forSystem(TruckSystem.ENGINE),true,true))
        assertFalse(nav.openVolvo(truck("FH12",2005,"MAN"),true,true))
        assertEquals(MiniSearchPage.KIND,nav.page)
        for(exact in listOf(v,truck("FH4",2019),truck("FM12",1998))){
            assertTrue(nav.openVolvo(exact,true,true))
            assertEquals(MiniSearchPage.MANUAL,nav.page)
            assertFalse(nav.running)
            assertNull(nav.selected)
            assertNull(nav.attempt)
            assertFalse(nav.leaveVolvo(truck("FE",2006)))
            assertTrue(nav.leaveVolvo(exact))
            assertEquals(MiniSearchPage.KIND,nav.page)
        }
    }
    @Test fun allManualPathsWithAndWithoutId(){
        assertEquals(138,frames.size)
        val old=MiniVolvoRead.routes(truck("FH12",2005))
        val recent=MiniVolvoRead.routes(truck())
        assertEquals(32,old.size)
        assertEquals(31,recent.count{it.key.startsWith("A")})
        assertEquals(5,recent.filter{it.key.startsWith("B")}.map{it.rx}.distinct().size)
        for(p in old+recent)for(direct in listOf(false,true)){
            val result=replay(p.key,direct)
            val row=result.blocks.single()
            assertEquals(p.key,MiniBenchOutcome.SPP_CONNECTED,result.outcome)
            assertEquals(p.key,!direct,row.complete)
            assertTrue(row.responded)
            val size=when{
                !p.legacy()->2
                p.mid==136 && !direct->3
                p.mid==128->1
                else->0
            }
            assertEquals(p.key,size,row.codes.size)
        }
    }
    @Test fun refusalEmptyNoDataAndLinkLossAreDifferent(){
        val empty=replay("A10",replace="*608_19_02_FF",answer="*89 2 255")
        assertTrue(empty.blocks.single().complete && empty.blocks.single().codes.isEmpty())
        val silent=replay("A10",replace=Routes15.get("A10").open,answer="*255")
        assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,silent.outcome)
        assertFalse(silent.blocks.single().responded)
        assertFalse(silent.blocks.single().complete)
        val nrc=replay("B10",replace="*608_19_02_FF",answer="*127 25 49")
        assertTrue(nrc.message.contains("NRC 31") && !nrc.blocks.single().complete)
        val lost=replay("A10",replace="*608_19_02_FF",answer="IO")
        assertTrue(lost.transportIssue && !lost.blocks.single().complete)
        val close=replay("A28",replace="*607",answer="*255")
        assertTrue(close.transportIssue && !close.blocks.single().complete)
        assertEquals(2,close.blocks.single().codes.size)
        val partial=replay("J88",replace=frames.getValue("J88 init").first{it[0].startsWith("*608P")}[0],answer="IO")
        assertEquals(3,partial.blocks.single().codes.size)
        assertFalse(partial.blocks.single().complete)
        assertEquals(MiniBenchOutcome.FAILED,replay("J80",firmware="3199").outcome)
        assertTrue(replay("J80",firmware="3200").blocks.single().complete)
    }
    @Test fun requiresMatchingTruckModeAndCable(){
        val a=req("B11")
        val b=req("B11b")
        assertEquals(a.route.rx,b.route.rx)
        assertNotEquals(a.route.tx,b.route.tx)
        assertTrue(a.matches(a.events(),a.label))
        assertFalse(a.matches(b.events(),a.label))
        assertFalse(a.matches(a.events().drop(1),a.label))
        assertFalse(a.matches(a.events(),b.label))
        assertTrue(MiniVolvoRead.routes(truck("FH",2019,"Other")).isEmpty())
        assertTrue(MiniVolvoRead.routes(truck("VNL",2019)).isEmpty())
        assertTrue(runCatching{MiniVolvoRead.Request(truck(),"J80")}.isFailure)
        assertTrue(runCatching{MiniVolvoRead.Request(truck("FH12",2005),"J80",d4=true)}.isFailure)
        assertTrue(runCatching{MiniVolvoRead.Request(truck("FH12",2005),"J88",true,true)}.isFailure)
        assertTrue(runCatching{MiniVolvoRead.Request(truck(),"A10",detail=true)}.isFailure)
    }
    @Test fun framingAndHeldSpp(){
        val inbox=MiniSppInbox()
        val turn=requireNotNull(inbox.begin())
        fun exchange(tx:String,rx:String){
            turn.beforeWrite(tx=="*203")
            val line=MiniVolvoRead.Line()
            var answer:String?=null
            for(b in ("\u0005\r\n"+rx+"\r").toByteArray()){
                assertTrue(inbox.receive(byteArrayOf(b),1))
                answer=line.feed(byteArrayOf(turn.read().toByte()))
            }
            assertEquals(rx,answer)
            turn.response(tx,requireNotNull(answer))
        }
        exchange("*607","*1")
        exchange("*203","*0 2300")
        assertTrue(turn.finish(true))
        for(s in listOf("*1\r*2\r","bad\r","*1\u0000\r","*"+"x".repeat(16384)))
            assertTrue(runCatching{MiniVolvoRead.Line().feed(s.toByteArray())}.isFailure)
    }
    @Test fun lastTwoAttemptsStayWithTheirOriginalSelection(){
        val saved=MiniVolvoResults()
        val a=req("A10")
        val b=req("A28")
        saved.start(a,"one","device");saved.finish("first")
        saved.start(b,"one","device");saved.finish("second")
        assertEquals(listOf(b.label+"\nsecond",a.label+"\nfirst"),saved.visible(truck(),"one","device"))
        assertTrue(saved.visible(truck(),"two","device").isEmpty())
        assertTrue(saved.visible(truck(),"one","changed").isEmpty())
        assertTrue(saved.visible(truck("FH12",2005),"one","device").isEmpty())
    }
}
