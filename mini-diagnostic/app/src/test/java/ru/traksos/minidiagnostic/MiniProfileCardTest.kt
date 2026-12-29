package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProfileCardTest {
    private val rows = MiniProfileIndex.rows
    private fun find(q: String) = MiniProfileIndex.find(q)

    @Test fun coverageAndSeparation() {
        assertEquals(640, rows.size)
        assertEquals(mapOf(
            CardProof.REPLY to 15, CardProof.OPEN to 31, CardProof.COMPARE to 11,
            CardProof.TEMPLATE to 18, CardProof.MID to 287, CardProof.DEMO to 3,
            CardProof.PAIR to 199, CardProof.CONFLICT to 1, CardProof.PARTIAL to 36,
            CardProof.ARCHIVE to 39
        ), rows.groupingBy { it.card.proof }.eachCount())
        for (r in rows) {
            val card = r.card
            assertTrue(r.ref, listOf(card.title, card.command, card.identification, card.connection,
                card.missing, r.connection.address).all { it.isNotBlank() })
            if (r.excluded || "citaro" in r.name) assertEquals(CardProof.ARCHIVE, card.proof)
            if (card.proof == CardProof.REPLY) {
                assertNotNull(r.connection.recordedId)
                assertTrue(r.opening.startsWith("*66A_1_250_"))
                assertTrue(card.identification.contains("*608_17_FF_FF"))
            }
            if (card.proof in setOf(CardProof.REPLY, CardProof.OPEN)) {
                assertEquals(r.opening, card.command)
                assertTrue(r in MiniProfileIndex.matches(r.make, card.command))
            } else assertEquals("", r.opening)
        }
        assertEquals(601, find("").size)
        assertTrue(find("citaro").isEmpty())
        assertTrue(find("servicereset").isEmpty())
        assertTrue(find("v129").isEmpty())
        assertEquals(CardProof.CONFLICT, find("V004").single().card.proof)
        assertNull(find("V565").single().connection.mid)
    }

    @Test fun demoUsesExactProfileNotJustMid() {
        val three = mapOf("*66F_88" to 498, "*66F_A3" to 615, "*66F_E8" to 632)
        for ((cmd, id) in three) {
            val v = find(cmd).single()
            assertEquals(id, v.number)
            assertEquals(CardProof.DEMO, v.card.proof)
            assertEquals(CardProof.MID, MiniProfileCards.of(v.copy(sim = "2")).proof)
            assertTrue(find(cmd + "_1C").isEmpty())
            assertNull(MiniProfileIndex.event("Volvo", cmd))
        }
        assertTrue(find("MID136").size > 3)
        assertTrue(find("Рено MID136").all { it.card.proof == CardProof.MID })
        assertEquals(3, find("*608_00_C2").size)
        val rejected = find("*66F_80")
        assertEquals(13, rejected.size)
        assertTrue(rejected.all { it.card.proof == CardProof.MID && "Wrong cable" in it.connection.address })
        assertNull(MiniProfileIndex.event("Volvo", "*66F_80"))
        assertTrue(find("*66F_80_1C").isEmpty())
    }

    @Test fun scopedComponentsAndAddressLookup() {
        assertEquals("18DAF210", find("Вольво 0x18 DA 10 F2 D13K").single().key)
        assertEquals("18DAF228", find("Volvo 18-da-28-f2").first().key)
        assertEquals("18DAF13D", find("мерседес 18:da:3d:f1 A60").first().key)
        assertTrue(find("Volvo MID 150 A16").isNotEmpty())
        assertTrue(find("рено MID 233 ADS").isNotEmpty())
        assertTrue(find("MID 136 4x2 тягач").isNotEmpty())
        assertTrue(find("X43").isNotEmpty())
        assertTrue(find("X43").all {
            (it.make == "Volvo" && it.pattern.startsWith("68_") && it.model != "FE") ||
                (it.make == "Renault Trucks" && "C2c" in it.modelNote && it.connection.mid == null)
        })
        assertTrue(find("Volvo 18DAF210").none { it.key.startsWith("1F40") })
        assertTrue(find("18DAF903").none { it.key == "18DAF9031" })
        assertEquals(8, rows.count { MiniProfileCards.alternate(it) != null })
        assertEquals(449, MiniProfileCards.alternate(find("V450").single())?.number)
        assertNull(MiniProfileCards.alternate(find("V472").single()))
        assertNull(find("V450").single().connection.requestId)
    }

    @Test fun noCrossingOfSimRateOrCommandBoundaries() {
        val route = find("V356").single()
        assertEquals(CardProof.COMPARE, route.card.proof)
        assertTrue(route in find(route.card.command))
        assertTrue(find(route.card.command + "_00").isEmpty())
        assertNull(MiniProfileIndex.event("Scania", route.card.command))
        assertEquals(15, find("*608_17_FF_FF").size)
        assertTrue(find("Скания 18DAFA27").all { it.connection.responseId == "18DAFA27" })
        assertTrue(find("Скания 1CDAFA27").none { it.card.proof == CardProof.REPLY })
        assertTrue(find("V443").single().card.identification.contains("V442"))
        assertEquals(442, find("V442").single().number)
    }

    @Test fun saeReferenceIsBoundToOneMidAndNeverAnAdapterFrame() {
        val withMid = rows.filter { it.card.parameters.isNotEmpty() }
        assertEquals(290, withMid.size)
        assertEquals(155, withMid.count { it.state == "mid" })
        assertEquals(81, withMid.flatMap { it.card.parameters }.map { it.lookup }.distinct().size)
        for (r in rows) {
            val p = r.card.parameters
            if (r.connection.mid == null) assertTrue(p.isEmpty()) else {
                assertEquals(listOf(243, 234, 194), p.map { it.parameter })
                assertEquals(listOf("80 F3 ", "80 EA ", "80 C2 ").map { it + r.key }, p.map { it.lookup })
                assertTrue(p.all { it.mid == r.connection.mid })
                assertTrue(p.all { MiniProfileIndex.event(r.make, it.lookup) == null })
            }
        }
        assertEquals(find("MID136"), find("80 F3 88"))
        assertEquals(find("Вольво MID150"), find("Вольво 80-EA-96"))
        assertEquals(find("Рено MID233"), find("Рено 0x80C2E9"))
        assertTrue(find("80 C2 AB").isEmpty())
        assertTrue(find("MID128 80 C2 88").isEmpty())
        assertTrue(find("80 F3 88 80 EA 80").isEmpty())
    }

    @Test fun drawingReferencesDoNotChangeTheChannel() {
        assertEquals(394, rows.count { it.card.component.isNotBlank() })
        assertEquals(39, rows.count { it.make == "Scania" && it.card.component.isNotBlank() })
        assertEquals(12, rows.count { it.make == "MAN" && it.card.component.isNotBlank() })
        val coo = find("V354").single()
        assertTrue("E30" in coo.card.component)
        assertTrue("K1" in coo.card.connection)
        assertFalse("K2" in coo.card.connection)
        assertTrue("K2" in find("V403").single().card.connection)
        assertTrue(rows.filter { it.make == "Scania" && it.pattern.startsWith("6A_1_500") }
            .none { "PGRT" in it.card.component || "K1" in it.card.connection })
        assertTrue("A435" in find("V027").single().card.component)
        assertTrue("X2544" in find("V027").single().card.connection)
        assertFalse("X2544" in find("V003").single().card.connection)
        assertFalse("X200" in find("V004").single().card.connection)
        assertTrue("A1124" in find("V012").single().card.component)
        assertTrue(find("V012").single().opening.isEmpty())
    }
}
