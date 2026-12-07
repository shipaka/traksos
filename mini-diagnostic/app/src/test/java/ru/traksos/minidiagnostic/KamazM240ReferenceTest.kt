package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KamazM240ReferenceTest {
    @Test fun exactPairOnly() {
        assertEquals("P1011", KamazM240Reference.lookup(523613,7)?.pCode)
        assertEquals("P0092",KamazM240Reference.lookup(523613,3)?.pCode)
        assertNull(KamazM240Reference.lookup(523613,2))
        assertEquals("P008A", KamazM240Reference.lookup(94,1)?.pCode)
        assertEquals("P008B", KamazM240Reference.lookup(94,0)?.pCode)
    }
    @Test fun referencesUniqueAndScoped() {
        val entries = KamazM240Reference.entries
        assertEquals(274, entries.size)
        assertEquals(entries.size, entries.map { it.spn to it.fmi }.toSet().size)
        assertTrue(entries.all { it.page in 1..17 && it.cause.isNotBlank() && it.check.isNotBlank() })
        assertTrue(KamazM240Reference.lookup(639,19)!!.pCode.contains("U0113 / P0863"))
        assertEquals("P0045 / P1680",KamazM240Reference.lookup(1188,5)?.pCode)
        assertEquals("P0047 / P1680",KamazM240Reference.lookup(1188,4)?.pCode)
        assertEquals("P0048 / P1680",KamazM240Reference.lookup(1188,3)?.pCode)
        assertEquals("P0124A",KamazM240Reference.lookup(641,8)?.pCode)
        assertEquals("P0087",KamazM240Reference.lookup(157,1)?.pCode)
        assertEquals("P0120",KamazM240Reference.lookup(29,5)?.pCode)
        assertTrue(KamazM240Reference.format(KamazM240Reference.lookup(523613,7)!!).contains("Не разгерметизировать"))
    }
}
