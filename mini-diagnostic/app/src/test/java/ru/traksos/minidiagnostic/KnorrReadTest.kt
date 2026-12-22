package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KnorrReadTest {
    private val end="*225 255 255 255 255 255 255"
    private val first="*225 254 198 12 143 0 255 225 1 198 12 2 1 255"

    @Test fun variantIsOnlyACandidate(){
        assertTrue(KnorrRead.candidate("*98 0 0 9 2 17 10"))
        assertTrue(KnorrRead.candidate("*98 0 0 9 2 18 11"))
        for(bad in listOf("*98 0 0 9 3 17 10","*98 0 0 9 2 17","*98 0 0 9 2 18 9 10",
            "*98 0 0 9 2 255 255","*98 0 0 9 2 0 0","*127 34 31","*!"))
            assertFalse(KnorrRead.candidate(bad))
    }

    @Test fun listStopsAtMarkerAndChecksIndex(){
        val values=mutableListOf<Int>()
        val replies=listOf(first,end).iterator()
        assertEquals("COMPLETE",KnorrRead.list({replies.next()},values))
        assertEquals(listOf(143),values)
        values.clear()
        assertEquals("UNKNOWN_FORMAT",KnorrRead.list({first},values))
        assertEquals(listOf(143),values)
    }
    @Test fun emptyIsDistinctFromRefusal(){
        assertEquals("EMPTY_MARKER",KnorrRead.list({end},mutableListOf()))
        assertEquals("ACCESS_DENIED",KnorrRead.list({"*127 161 51"},mutableListOf()))
        assertEquals("REFUSED",KnorrRead.list({"*!"},mutableListOf()))
        assertEquals("UNKNOWN_FORMAT",KnorrRead.list({"*225 254"},mutableListOf()))
    }
    @Test fun unknownAdapterDoesNotOpenAnySession(){
        val commands=mutableListOf<String>()
        val state=KnorrRead.read({ cmd->
            commands.add(cmd)
            if(cmd=="*203")"*0 2391" else "*UNKNOWN"
        },mutableListOf())
        assertEquals("ADAPTER",state)
        assertEquals(listOf("*203","*20A"),commands)
    }

    @Test fun serialMustBeStableButNeedNotMatchTheRecording(){
        for(second in listOf("*987654","*0 987654","*123456","*!","*255","*0")){
            val serials=listOf("*987654",second).iterator()
            val state=KnorrRead.read({cmd->when(cmd){
                "*203" -> "*0 2498"
                "*20A" -> "*CDP+"
                "*200" -> serials.next()
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                "*66C_6E_125_0_4F0_4F1" -> "*!"
                else -> error(cmd)
            }},mutableListOf())
            assertEquals(if(second.endsWith("987654"))"SETUP_UNCONFIRMED" else "ADAPTER",state)
        }
    }
}

class KnorrLiveTest {
    // Reply fixtures from pricep1, frames 28932–29966. Only the list is replayed.
    private val replies=listOf(
        "*225 254 198 12 143 0 255 225 1 198 12 2 1 255",
        "*225 254 198 12 10 0 255 225 2 198 12 2 1 255",
        "*225 254 125 12 113 0 255 225 3 125 12 1 1 255",
        "*225 254 198 12 61 0 255 225 4 198 12 2 2 255",
        "*225 254 125 12 115 0 255 225 5 125 12 3 1 255",
        "*225 255 255 255 255 255 255")
    private val trace=mutableListOf<String>()
    private val seen=mutableListOf<Int>()
    private fun exercise(stop:String="",info:Boolean=false):String {
        var active=false
        return KnorrRead.read({cmd->
            trace.add(cmd)
            when {
                cmd==stop -> error("stopped")
                cmd=="*203" -> if(active)"*1 2374" else "*0 2391"
                cmd=="*20A" -> "*CDP+"
                cmd=="*200" -> "*987654"
                cmd=="*201" -> "*3201"
                cmd=="*60b" -> "*128"
                cmd=="*60bc" -> "*121"
                cmd.startsWith("*66C_") || cmd=="*606_T" -> "*2"
                cmd.startsWith("*605_K_") -> "*100"
                cmd=="*605_P_FF" -> "*255"
                cmd=="*605_E_FA" -> "*250"
                cmd=="*608_22_00_00" -> "*98 0 0 9 2 17 10"
                cmd=="*607_82" -> "*1"
                cmd=="*608_10_01" -> {active=true;"*80 1 255 255 255 255 255"}
                cmd.startsWith("*606_1_A1_0") -> replies[cmd.last().digitToInt()-1]
                else -> error(cmd)
            }
        },mutableListOf(),{error("variant")},object:KnorrRead.Live{
            override fun identity(hex:String){identifier=hex}
            override fun pause(millis:Int,identifying:Boolean){
                assertEquals(identifying,millis==3049)
                trace.add("wait $millis")
                if(stop=="wait $millis")error("stopped")
            }
            override fun row(index:Int,value:Int){
                assertEquals("*606_1_A1_0$index",trace.last())
                seen.add(value)
            }
        },info)
    }
    private var identifier=""
    @Test fun identifyWithoutSession(){
        assertEquals("IDENTIFIED",exercise(info=true))
        assertEquals("09 02 11 0A",identifier)
        assertEquals(listOf("*607_82","*203","wait 652","*203"),trace.takeLast(4))
        assertEquals(1,trace.count{it.startsWith("*66C_")})
        assertFalse(trace.any{it=="*608_10_01" || it.startsWith("*606_1_A1_")})
    }
    @Test fun timingAndLiveRows(){
        assertEquals("COMPLETE",exercise())
        val i=trace.indexOf("*608_22_00_00")
        assertEquals(listOf("*606_T","wait 3049"),trace.subList(i-2,i))
        assertEquals(listOf("*607_82","*203","wait 652","*203"),trace.subList(i+1,i+5))
        assertEquals(listOf(143,10,113,61,115),seen)
        assertEquals("*607_82",trace.last())
    }
    @Test fun cancellationDuringSetupNeverSendsIdentification(){
        assertEquals("stopped",runCatching{exercise("wait 3049")}.exceptionOrNull()?.message)
        assertFalse("*608_22_00_00" in trace)
    }
    @Test fun interruptedListHasAlreadyPublishedFirstTwoRows(){
        assertEquals("stopped",runCatching{exercise("*606_1_A1_03")}.exceptionOrNull()?.message)
        assertEquals(listOf(143,10),seen)
        assertEquals("09 02 11 0A",identifier)
    }
}
