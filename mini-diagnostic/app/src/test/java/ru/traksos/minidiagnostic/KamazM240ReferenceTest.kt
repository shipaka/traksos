package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class KamazM240ReferenceTest {
    @Test fun exactPairOnly() {
        assertEquals("P1011", KamazM240Reference.lookup(523613,7)?.pCode)
        assertNull(KamazM240Reference.lookup(523613,3))
        assertEquals("P008A", KamazM240Reference.lookup(94,1)?.pCode)
        assertEquals("P008B", KamazM240Reference.lookup(94,0)?.pCode)
    }
    @Test fun referencesUniqueAndScoped() {
        val entries = KamazM240Reference.entries
        assertEquals(10, entries.size)
        assertEquals(entries.size, entries.map { it.spn to it.fmi }.toSet().size)
        assertTrue(entries.all { it.page in 1..2 })
    }
}
