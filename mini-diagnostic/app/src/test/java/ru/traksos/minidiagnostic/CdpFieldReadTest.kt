package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpFieldReadTest {
    private val first=CdpBtBenchProfile.SCANIA_S_ENGINE_18
    private val second=CdpBtBenchProfile.SCANIA_S_ENGINE_1C
    @Test fun exactScopeAndConsent(){
        assertEquals(9,CdpBtBenchProfile.entries.count{CdpFieldRead.supports(it)})
        assertEquals(8,CdpBtBenchProfile.entries.count{CdpFieldRead.entry(it)})
        assertFalse(CdpFieldRead.valid(second,CdpFieldRead.events(first)))
        assertFalse(CdpFieldRead.valid(first,emptyList()))
        for(p in CdpBtBenchProfile.entries){
            if(CdpFieldRead.entry(p))assertTrue(CdpFieldRead.valid(p,CdpFieldRead.events(p)))
            var sent=false
            assertTrue(runCatching{CdpFieldRead.run(p,false,{_,_->sent=true;""},{})}.isFailure)
            assertFalse(sent)
        }
    }
    @Test fun capturedFallbackOnlyAfterNoDataAndIdle(){
        val sent=mutableListOf<String>()
        fun simulate(reply:String,close:String="*1"):MiniBenchResult{
            sent.clear()
            return CdpFieldRead.attempt(first,{cmd,_->
                sent.add(cmd)
                when(cmd){
                    first.opening,second.opening -> "*256"
                    "*608_1A_80" -> reply
                    "*607" -> close
                    "*203" -> "*0 2274"
                    else -> error(cmd)
                }
            },{})
        }
        assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,simulate("*255").outcome)
        assertEquals(listOf(first.opening,"*608_1A_80","*607","*203",second.opening,"*608_1A_80","*607","*203"),sent)
        assertEquals(MiniBenchOutcome.FAILED,simulate("*255","*!").outcome)
        assertFalse(second.opening in sent)
        assertEquals(MiniBenchOutcome.SPP_CONNECTED,simulate("*90 128 49 50").outcome)
        assertFalse(second.opening in sent)
    }
    @Test fun exactReplyOnly(){
        for(rx in listOf("*256","*255","*1","*90 128","*90 128 0","*90 128 300","*90 128 3\r*1"))
            assertNull(CdpFieldRead.identity(first,rx))
        val fh=CdpBtBenchProfile.VOLVO_FH4_ENGINE
        assertEquals("31 32",CdpFieldRead.identity(fh,"*98 241 145 49 50"))
        assertNull(CdpFieldRead.identity(fh,"*90 128 49 50"))
        assertNull(CdpFieldRead.identity(CdpBtBenchProfile.ISUZU_F_ENGINE,"*98 241 145 49 50"))
    }
}
