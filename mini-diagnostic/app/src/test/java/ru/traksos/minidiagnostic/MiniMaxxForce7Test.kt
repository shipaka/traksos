package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniMaxxForce7Test {
    @Test fun roundTrip(){
        assertEquals(241,MiniMaxxForce7.entries.size)
        for(e in MiniMaxxForce7.entries){
            assertEquals(e,MiniMaxxForce7.pair(e.spn,e.fmi))
            val text=requireNotNull(MiniLocalCodes.lookup(MiniDtcQuery(false,"MF7 "+e.code)))
            assertTrue(text.contains("SPN "+e.spn+" / FMI "+e.fmi+"\n"+e.label))
            assertTrue(e.fmi in 0..31 && e.label.isNotBlank())
        }
        assertNull(MiniMaxxForce7.manual("2179"))
        assertNull(MiniMaxxForce7.manual("MF7 21790"))
        assertNull(MiniMaxxForce7.pair(100,31))
        assertEquals(2314,MiniMaxxForce7.pair(100,7)?.code)
        assertTrue(MiniMaxxForce7.manual("MaxxForce 7 DTC 4448")!!.contains("Цилиндр 8"))
        assertFalse(MiniLocalCodes.variants(100,7,TruckSystem.BRAKES).orEmpty().contains("MaxxForce"))
        assertTrue(MiniLocalCodes.variants(100,7,TruckSystem.ENGINE)!!.contains("2314"))
    }
}
