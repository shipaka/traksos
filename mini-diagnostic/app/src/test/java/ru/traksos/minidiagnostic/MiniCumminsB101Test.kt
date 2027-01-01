package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniCumminsB101Test {
    @Test fun allDocumentedMonitors(){
        val rows=MiniCumminsB101.rows
        assertEquals(351,rows.size)
        assertEquals(351,rows.distinctBy{it.spn to it.fmi}.size)
        assertEquals(143,rows.map{it.spn}.distinct().size)
        val ids=mutableSetOf<Int>()
        for(r in rows){
            assertTrue(r.fmi in 0..31)
            assertTrue(MiniCumminsB101.variant(r.spn,r.fmi)!!.contains(r.title))
            for(id in r.ids){
                assertTrue(ids.add(id))
                val v=MiniLocalCodes.lookup(MiniDtcQuery(false,"B101 SE$id"))!!
                assertTrue(v.contains("SPN "+r.spn+" / FMI "+r.fmi+"\n"+r.title))
            }
        }
        assertEquals(508,ids.size)
        assertNull(MiniCumminsB101.manual("1379"))
        assertNull(MiniCumminsB101.manual("SE1379X"))
        assertNull(MiniCumminsB101.variant(100,31))
        assertTrue(MiniCumminsB101.manual("se1379")!!.contains("2623 / FMI 4"))
        assertTrue(MiniCumminsB101.variant(639,9)!!.contains("вариантов"))
        assertFalse(MiniLocalCodes.variants(100,1,TruckSystem.BRAKES).orEmpty().contains("B101"))
    }
}
