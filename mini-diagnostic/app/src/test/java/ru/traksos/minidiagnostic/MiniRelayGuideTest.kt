package ru.traksos.minidiagnostic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MiniRelayGuideTest {
    @Test fun allR6PairsAreSelectableOnlyByProtocolAndOrderedPins() {
        val can = "6/14 3/11 11/12 8/9 10/8 12/13".split(' ')
        val kl = ("1/1 7/15 7/1 6/1 15/1 2/1 10/1 15/7 13/1 14/1 6/3 3/1 12/1 11/1 " +
            "8/1 1/11 3/9 3/2 9/8 10/11 9/1 2/8 14/3 7/8 9/15 10/8 9/11").split(' ')
        val titles = can.map { "CAN $it" } + kl.map { "K/L $it" }
        assertEquals(titles, MiniRelayGuide.all.map { it.substringBefore(" · ") })
        for ((title, text) in titles.zip(MiniRelayGuide.all)) {
            val pair = title.substringAfter(' ')
            assertEquals("$text\n${MiniRelayGuide.limitations}", MiniRelayGuide.forPair(pair, title.startsWith("CAN ")))
            assertTrue(text.contains(" → OBD ${pair.substringBefore('/')}\n"))
            assertTrue(text.contains(" → OBD ${pair.substringAfter('/')}"))
        }
        assertNull(MiniRelayGuide.forPair("14/6", true))
        assertNull(MiniRelayGuide.forPair("6/14", false))
        assertNull(MiniRelayGuide.forPair("7/15", true))
        assertNull(MiniRelayGuide.forPair("10/0", false))
    }

    @Test fun switchedContactsMatchIndicesOnBothBranches() {
        val contact = Regex("""RE(\d{4})\((\d)→(\d)\)""")
        for (text in MiniRelayGuide.all) {
            val lines = text.lines()
            val indices = lines.first().substringAfter("реле ").split(", ").map { it.toInt() }.toSet()
            val switched = mutableSetOf<Int>()
            for (line in lines.slice(1..2)) {
                val matches = contact.findAll(line).toList()
                assertTrue(matches.isNotEmpty())
                for (match in matches) {
                    val (number, a, b) = match.destructured
                    val index = number.toInt() - 1000
                    val pins = setOf(a.toInt(), b.toInt())
                    if (index in indices) {
                        assertTrue(pins == setOf(3, 4) || pins == setOf(5, 6))
                        switched += index
                    } else {
                        assertTrue(pins == setOf(2, 3) || pins == setOf(6, 7))
                    }
                }
            }
            assertEquals(indices, switched)
        }
    }

    @Test fun samePinsCanUseDifferentDrivers() {
        val can = requireNotNull(MiniRelayGuide.forPair("10/8", true))
        val kl = requireNotNull(MiniRelayGuide.forPair("10/8", false))
        assertTrue(can.contains("H · RE1000(4→3)"))
        assertTrue(kl.contains("K · RE1002(4→3)"))
        assertTrue(kl.contains("L* условна"))
        assertTrue(requireNotNull(MiniRelayGuide.forPair("10/1", false)).contains("не заменяет K10"))
    }

    @Test fun calculatedPathsRetainTheirEvidenceNotes() {
        assertTrue(requireNotNull(MiniRelayGuide.forPair("3/11", true)).contains("В исходной таблице"))
        val calculated = requireNotNull(MiniRelayGuide.forPair("12/13", true))
        assertTrue(calculated.contains("RE1010(3→2) → RE1013(3→4) → OBD 12"))
        assertTrue(calculated.contains("На машине не проверяли"))
        assertTrue(requireNotNull(MiniRelayGuide.forPair("11/12", true)).contains("RE1013(3→2) → OBD 11"))
    }
}
