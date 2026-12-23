package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class Trailer66BTest {
    private val f=listOf(TrailerIso7638.F1,"*256","*606T")
    private val e=listOf("*66B_1_125_18CEC8E8_18CEE8C8_000_0B_18CEC8E8_0B_02_3E_00_FF_FF_FF_FF_100#",
        "*256","*608F01_00","*1 0","*606P001_0C02C820_FF_FF_FF_FF_FF_FF_FF_FF","*1","*606T")
    private val end=listOf("*607","*1")
    private val replies=listOf("*2","*608_19_07_E0_FF","*89 7 255 3 0 1",
        "*608_19_08_E0_FF","*89 8 255 32 1 18 52 86 8")+end
    private fun runTrace(lines:List<String>,split:Int=-1):List<String>{
        val r=MiniFamilyRoutes()
        lines.forEachIndexed { i,s ->
            if(i==split)r.boundary("a")
            r.feed("a",i%2==0,
                s,i+1,i*1000L)
        }
        return r.routes().filter{it.contains("66B")}
    }
    @Test fun recordedTimeouts(){
        for(prefix in listOf(e,f)){
            val trace=prefix+end
            // The close TX follows an unanswered TX, then RX.
            val r=MiniFamilyRoutes()
            trace.forEachIndexed{i,s->
                r.feed("a",if(i<prefix.size)i%2==0 else s=="*607",s,i+1,
                    i*1000L+if(i>=prefix.size)35_008_000L else 0L)
            }
            assertTrue(r.routes().single().contains("нет RX после 606T · 35009"))
        }
    }
    @Test fun twoAttemptsSameDevice(){
        val routes=MiniFamilyRoutes()
        var time=0L
        var frame=0
        fun emit(tx:Boolean,s:String,delay:Long=10_000L){
            time+=delay
            routes.feed("usb",tx,s,++frame,time)
        }
        for(prefix in listOf(f,e)){
            prefix.forEachIndexed{i,s->emit(i%2==0,s)}
            emit(true,"*607",if(prefix==f)35_018_000L else 35_009_000L)
            emit(false,"*1")
            emit(true,"*203")
            emit(false,"*0 2400")
        }
        assertEquals(2,routes.routes().size)
        assertTrue(routes.routes()[0].contains("66B F1") && routes.routes()[0].contains("35018"))
        assertTrue(routes.routes()[1].contains("66B E8") && routes.routes()[1].contains("35009"))
        assertTrue(routes.faults().isEmpty())
    }
    @Test fun syntheticPairs(){
        for(prefix in listOf(e,f)){
            assertTrue(runTrace(prefix+replies).single().contains("123456/08"))
            assertFalse(runTrace(prefix+"*2"+end).single().contains("DTC"))
            assertFalse(runTrace(prefix+replies.map{if(it=="*2")"*256" else it}).any{it.contains("DTC")})
            assertTrue(runTrace(prefix+replies.dropLast(1)).isEmpty())
            assertTrue(runTrace(prefix+replies,split=prefix.size+1).isEmpty())
            assertTrue(runTrace(prefix+replies.map{it.replace("255 3 0 1","255 3 0 2")}).single().contains("COUNT_CHANGED"))
            assertTrue(runTrace(prefix+listOf("*2","*608_19_07_E0_FF","*127 25 51")+end).single().contains("NRC_33"))
        }
        assertTrue(runTrace(e.dropLast(5)+listOf("*606T")+replies).isEmpty())
    }
}
