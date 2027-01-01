package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProfileRouteNotesTest {
    private fun find(q: String) = MiniProfileIndex.find(q)

    @Test fun preserveAddressesAndVariants() {
        val volvo = find("0x1F 41 FF F2")
        assertEquals(3, volvo.size)
        assertTrue(volvo.all { it.key in setOf("1F40F210", "1F40F211") &&
            it.make == "Volvo" && it.sim == "1" && it.connection.requestId == null &&
            it.opening.isEmpty() && "22 F1 81" in it.card.identification })
        assertTrue(find("1F4110F2").isEmpty())
        assertTrue(find("1F41FFF21").isEmpty())
        assertEquals("V001", find("Allison 55808").single().ref)
        assertTrue(find("V002").single().connection.requestId == null)
        assertEquals(2, find("ZF 14230").size)
        assertEquals(35, find("MAN X200").size)
        assertEquals(16, find("MAN X2544").size)
        assertTrue(find("MAN X200").none { it.state == "conflict" })
        assertEquals(46, MiniProfileIndex.rows.count { it.opening.isNotBlank() })
    }

    @Test fun j1587ChecksBoundariesAndDirection() {
        val hits = find("MID 136")
        assertTrue(hits.isNotEmpty())
        for (frame in listOf("AC 80 F3 88 59", "88C200B6", "88 ea 02 41 42 09"))
            assertEquals(hits, find("J1587: $frame"))
        for (frame in listOf("", "88 C2 00 B7", "88 C2 01 B5", "88 80 F3 88 7D",
            "AC 80 F3 88", "88 EA 02 4 142 09", "88 C2 00 B6 00", "88 C2 00 " + "00 ".repeat(20)))
            assertTrue(frame, find("J1587: $frame").isEmpty())
    }

    @Test fun physicalReplyOnly() {
        for (frame in listOf("83 F0 10 5A 80 01 5E", "80F010035A80015E", "82 F0 10 57 00 D9")) {
            val hit = find("kwp: $frame").single()
            assertEquals("V027", hit.ref)
            assertEquals(CardProof.TEMPLATE, hit.card.proof)
            assertNull(MiniProfileIndex.event("MAN", frame))
        }
        for (frame in listOf("82 F0 2A 57 00 F3", "82 F0 10 7E 00 00", "82 F0 10 57 00 DA",
            "82 10 F0 57 00 D9", "83 F0 10 57 00 DA", "80 F0 10 03", "82 F0 10 57 00 D9 FF"))
            assertTrue(frame, find("KWP: $frame").isEmpty())
    }
}
