package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ScaniaS6Test {
    @Test fun journalSeparatesOutcomes(){
        assertEquals("S6_00_ID_UNCONFIRMED",ScaniaS6.outcome("00",null,false))
        assertEquals("S6_00_DTC_UNREAD",ScaniaS6.outcome("00",null,true))
        assertEquals("S6_00_ZERO_DTC",ScaniaS6.outcome("00",emptyList(),true))
        assertEquals("S6_00_DTC_COUNT_1",ScaniaS6.outcome("00",listOf("Код 576"),true))
    }

    @Test fun listAndNoReplyAreDistinct(){
        assertEquals(emptyList<String>(),ScaniaS6.decode("*87 0"))
        assertEquals(listOf("Код 4106","Код 4108"),ScaniaS6.decode(
            "*87 2 16 10 231 1 32 9 10 12 88 41 16 12 231 1 32 9 10 12 88 41"))
        for(bad in listOf("*!","*87 0 1","*87 1","*87 -1","*87 256","*87 1 16 10"))
            assertNull(ScaniaS6.decode(bad))
    }

    @Test fun wrongEngineClosesWithoutDtcOrOtherRoutes(){
        val sent=mutableListOf<String>()
        ScaniaS6.scan({ command->
            sent.add(command)
            when(command){
                "*203" -> "*0 2498"
                "*20A" -> "*CDP+"
                "*200" -> "*100251"
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                "*66A_1_250_18DA00FA_18DAFA00_000_0" -> "*256"
                "*608_1A_80" -> "*90 128 "+List(360){"0"}.joinToString(" ")
                "*607" -> "*1"
                else -> error(command)
            }
        }){id,_,codes,identified->
            assertEquals("00",id)
            assertFalse(identified)
            assertNull(codes)
        }
        assertEquals("*607",sent.last())
        assertEquals(1,sent.count{it.startsWith("*66A")})
    }
}
