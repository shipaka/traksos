package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniEatonShiftTest {
    @Test fun profileKeys(){
        listOf(113,138,124).forEachIndexed{i,total->
            val pairs=MiniEatonShift.rows.filter{it.model==i}.flatMap{r->r.modes.map{r.spn to it}}
            assertEquals(total,pairs.distinct().size)
            assertFalse(pairs.contains(629 to 1))
        }
        val text=MiniEatonShift.variants(788,7).joinToString()
        for(n in listOf(27,28,64))assertTrue(text.contains("FC $n"))
        assertNull(MiniEatonShift.byCode("25"))
        assertNull(MiniEatonShift.byCode("Gen3 25"))
        assertTrue(MiniEatonShift.byCode("UltraShift PLUS 43")!!.contains("769"))
        assertTrue(MiniEatonShift.byCode("Fuller Advantage 65")!!.contains("Gen2"))
        assertTrue(MiniLocalCodes.lookup(MiniDtcQuery(false,"Gen3 FC 27"))!!.contains("788"))
    }
}
