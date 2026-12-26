package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KamazM240SourceComparisonTest {
    @Test fun exactFactsAndOldDatabaseStaySeparate() {
        assertEquals(274,KamazM240Reference.entries.size)
        assertEquals(11,KamazM240SourceComparison.facts.size)
        assertEquals(11,KamazM240SourceComparison.facts.map{it.spn to it.fmi}.distinct().size)
        for(f in KamazM240SourceComparison.facts){
            val result=KamazM240SourceComparison.format(f.spn,f.fmi)!!
            assertTrue(result.contains(f.pCodes))
            assertTrue(result.contains("#page="+f.page))
            assertTrue(result.contains("строка "+f.row))
            assertTrue(result.contains("сверьте маркировку ЭБУ"))
        }
        assertNull(KamazM240Reference.lookup(520225,12))
        assertEquals("U0300",KamazM240Reference.lookup(520225,11)!!.pCode)
        assertEquals("P0220",KamazM240Reference.lookup(91,5)!!.pCode)
        assertEquals("P0120",KamazM240Reference.lookup(29,5)!!.pCode)
    }
    @Test fun contradictoryPedalTracksRemainVisible() {
        for((spn,old,new) in listOf(Triple(91,"P0220","P0120-08"),Triple(29,"P0120","P0220-08"))){
            val output=KamazM240SourceComparison.format(spn,5)!!
            assertTrue(output.contains("Неоднозначная расшифровка"))
            assertTrue(output.contains(old))
            assertTrue(output.contains(new))
            assertTrue(KamazM240SourceComparison.hasConflict(spn,5))
        }
        val transmission=KamazM240SourceComparison.format(639,19)!!
        assertTrue(transmission.contains("АКП"))
        assertTrue(transmission.contains("SCR"))
        assertTrue(KamazM240SourceComparison.hasConflict(639,19))
        assertFalse(KamazM240SourceComparison.hasConflict(639,9))
    }
    @Test fun neverSubstituteFmiOrUnknownCode() {
        for((spn,fmi) in listOf(520225 to 11,520223 to 11,523470 to 11,110 to 18,84 to 11)){
            val result=KamazM240SourceComparison.format(spn,fmi)!!
            assertTrue(result.contains("другая запись с тем же SPN не заменяет"))
        }
        for((spn,fmi) in listOf(91 to 6,29 to 4,639 to 8,520225 to 13,516255 to 11,524287 to 31)){
            assertNull(KamazM240SourceComparison.format(spn,fmi))
        }
        assertTrue(KamazM240SourceComparison.format(520225,12)!!.contains("U0300-57"))
        assertTrue(KamazM240SourceComparison.format(84,5)!!.contains("P0500-13"))
    }
}
