package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KamazEdc7P702ReferenceTest {
    @Test fun exactPairsAndSourceScope(){
        val rows=KamazEdc7P702Reference.entries
        assertEquals(235,rows.size)
        assertEquals(235,rows.map{it.spn to it.fmi}.distinct().size)
        assertEquals(273,rows.sumOf{it.sourceRows})
        assertEquals(21,rows.count{it.sourceRows>1})
        assertTrue(rows.all{it.fmi in 0..31 && it.check.isNotBlank()})
        assertNull(KamazEdc7P702Reference.lookup(190,31))
        assertTrue(KamazEdc7P702Reference.SCOPE.contains("P702V141"))
    }
    @Test fun keepSourceAlternativesAndDistinctEcuMeanings(){
        val sync=KamazEdc7P702Reference.lookup(190,12)!!
        assertTrue(sync.detail.contains("P0008"))
        assertTrue(sync.detail.contains("P0335"))
        assertTrue(KamazEdc7P702Reference.format(sync).contains("Несколько строк"))
        assertTrue(KamazEdc7P702Reference.lookup(651,11)!!.detail.contains("P1213"))
        assertTrue(KamazEdc7P702Reference.lookup(651,12)!!.detail.contains("P0201"))
        assertTrue(KamazEdc7P702Reference.lookup(523613,7)!!.detail.contains("P1018"))
        assertEquals("P1011",KamazM240Reference.lookup(523613,7)?.pCode)
        assertTrue(KamazEdc7P702Reference.lookup(523613,4)!!.check.contains("Не разгерметизировать"))
    }
}
