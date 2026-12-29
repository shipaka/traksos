package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniIsuzuTk4Test {
    private val reader = MiniIsuzuTk4
    private val plan get() = MiniDriverPlan.tk4()
    private val found = "*108 241 41 89 66 83 16 89 0 0 210"
    private val empty = "*108 241 41 89 0 0 210"
    private val sent = mutableListOf<String>()
    private val events = mutableListOf<String>()
    private val delays = mutableListOf<Long>()
    private val prefix = listOf("*203", "*20A", "*200", "*201", "*60b", "*60bc",
        "*203", "*200", "*201", "*60b", "*60bc")
    private val expected = prefix + listOf("*655_6C_F1", "*605_k_2000_6C_29_F1_3F", "*203",
        "*608_6C_29_F1_19_D2_FF_00", "*607", "*203", "*203")

    // USB sequence without the intervening clear. Synthetic adapter ID.
    private fun replay(value: String = found, vararg overrides: Pair<Int, String>): MiniBenchResult {
        sent.clear()
        events.clear()
        delays.clear()
        val replies = listOf("*0 2495", "*CDP+", "*123456", "*3201", "*128", "*121",
            "*0 2497", "*123456", "*3201", "*128", "*121", "*1", "*2000",
            "*1 2493", value, "*1", "*1 2492", "*0 2495")
        val changes = mapOf(*overrides)
        return reader.run(plan, { cmd, ms ->
            val idx = when (cmd) {
                "*607" -> 15
                "*203" -> if ("*607" in sent) 15 + sent.size - sent.indexOf("*607") else sent.size
                else -> sent.size
            }
            assertEquals(expected[idx], cmd)
            assertEquals(5000L, ms)
            sent.add(cmd)
            val reply = changes[idx] ?: replies[idx]
            if (reply == "dropped") throw java.io.IOException()
            reply
        }, { events.add(it) }, { delays.add(it) })
    }

    @Test fun exactMenuAndScope() {
        val groups = miniDriverIndex.entries.single { it.key.maker == "Isuzu" }.value
        val selected = MiniFieldKind.ELF.choices(groups).single { it.second.isTk4 }.second
        assertEquals(plan, selected)
        assertTrue(selected.current())
        assertEquals(2016, selected.truck?.year)
        assertEquals("N series", selected.truck?.model)
        assertEquals(TruckSystem.BRAKES, selected.truck?.system)
        assertEquals(listOf(MiniDriverStep.IsuzuTk4), selected.steps(true))
        assertTrue(MiniFieldKind.FORWARD.choices(groups).none { it.second.isTk4 })
        assertFalse(plan.copy(requirement = "").current())
        assertFalse(plan.copy(truck = null).current())
        assertFalse(plan.copy(extra = listOf(MiniDriverStep.Scania)).current())
        assertNull(MiniFieldNetwork.from(plan))
        val label = requireNotNull(MiniFieldVisit.start(plan)).journalLabel(plan.title)
        val tags = reader.events(plan)
        assertTrue(reader.valid(plan, tags, label))
        assertFalse(reader.valid(plan, tags.drop(1), label))
        assertFalse(reader.valid(plan, tags, label.replace("2016", "2011")))
        assertFalse(reader.valid(plan, tags, plan.title))
        assertThrows(IllegalArgumentException::class.java) {
            reader.run(MiniDriverPlan.field(MiniFieldKind.ELF), { _, _ -> error("no TX") }, {})
        }
    }

    @Test fun recordedFaultAndSource() {
        val result = replay()
        assertEquals(expected, sent)
        assertEquals(listOf(3500L, 300L), delays)
        assertEquals(MiniBenchOutcome.SPP_CONNECTED, result.outcome)
        val row = result.blocks.single()
        assertEquals(listOf("C0253"), row.codes)
        assertTrue(row.complete)
        val card = requireNotNull(miniDriverFault(row, 0))
        assertTrue(card.description.contains("заднего колеса"))
        assertTrue(card.action.contains("сверки"))
        assertTrue(card.origin!!.method.contains("TK4-24"))
        assertTrue(card.origin!!.channel.contains("0x29"))
        assertNull(reader.fault(row.copy(codes = listOf("C0254")), 0))
        assertNull(reader.fault(row.copy(id = "OBD_ENGINE"), 0))
        val visit = requireNotNull(MiniFieldVisit.start(plan))
        val report = MiniFieldReadout.resultText(plan, visit, result.blocks)
        assertTrue("C0253" in report && "TK4-24" in report)
        assertFalse("*608" in report || found in report || "OBD" in report)
    }

    @Test fun exactWireRepliesAfterSppConsumesOnlyCarriageReturn() {
        // Frames 25264, 30202 and 33656, with the original space before CR.
        val first = "*108 241 41 89 66 83 16 89 0 0 210 \r".dropLast(1)
        val after = "*108 241 41 89 0 0 210 \r".dropLast(1)
        assertEquals("C0253", replay(first).blocks.single().codes.single())
        val clear = replay(after).blocks.single()
        assertTrue(clear.complete && clear.codes.isEmpty())
        val other = replay(first.replace("66 83", "66 84")).blocks.single()
        assertFalse(other.complete)
        assertEquals("C0254", other.codes.single())
        for (invalid in listOf(first + " ", after + " ", " " + after, after.replace("41 ", "41  "),
            first + "\r", empty + "\t", first + "0", after + "*1")) {
            assertTrue(replay(invalid).blocks.isEmpty())
        }
    }

    @Test fun recordedEmptyAndNegativeCases() {
        val result = replay(empty)
        assertEquals(expected, sent)
        assertTrue(result.blocks.single().complete)
        assertTrue(result.blocks.single().codes.isEmpty())
        assertTrue(replay(empty, 16 to "*0 2495").blocks.single().complete)
        assertEquals(17, sent.size)
        for (invalid in listOf("*255", "*No respons", "*1", "*108 241 41 84", found + " 0",
            found.replace(" 41 ", " 40 "), found.replace(" 241 ", " 240 "), found.removeSuffix(" 210"),
            found.replace(" 16 ", " 17 "), empty.replace(" 89 ", " 88 "), "*108 241 41 89 0 0")) {
            assertNull(reader.decode(invalid))
            val response = replay(invalid)
            assertEquals(MiniBenchOutcome.FAILED, response.outcome)
            assertTrue(response.blocks.isEmpty())
            assertEquals(expected, sent)
        }
    }

    @Test fun noListWithoutReadinessAndNoFalseEmptyOnFailure() {
        for (change in listOf(3 to "*3200", 7 to "*55555", 10 to "*0", 11 to "*255",
                12 to "*1", 13 to "*0 2450", 13 to "*1")) {
            val result = replay(found, change)
            assertFalse(reader.command in sent)
            assertTrue(result.blocks.isEmpty())
            assertEquals(MiniBenchOutcome.FAILED, result.outcome)
        }
        assertTrue(replay(empty, 14 to "dropped").transportIssue)
        assertEquals(reader.command, sent.last())
        for (change in listOf(15 to "*0", 16 to "bad", 17 to "*1 2500", 17 to "dropped")) {
            val aborted = replay(empty, change)
            assertTrue(aborted.transportIssue)
            assertTrue(aborted.blocks.isEmpty())
            val retained = replay(found, change)
            assertTrue(retained.transportIssue)
            assertEquals("C0253", retained.blocks.single().codes.single())
            assertFalse(retained.blocks.single().complete)
        }
    }

    @Test fun differentChassisWordNeverGetsTheObservedFaultDescriptionOrACompleteList() {
        val result = replay(found.replace("66 83", "66 84"))
        assertEquals(MiniBenchOutcome.FAILED, result.outcome)
        val row = result.blocks.single()
        assertFalse(row.complete)
        val card = requireNotNull(miniDriverFault(row, 0))
        assertTrue(card.referenceOnly)
        assertEquals("C0254", card.code)
        assertTrue("42 54" in card.technical)
        assertFalse("колеса" in card.description)
        val v = requireNotNull(MiniFieldVisit.start(plan))
        val text = MiniFieldReadout.resultText(plan, v, result.blocks)
        assertTrue("C0254" in text && "C0253" !in text)
        for (pair in listOf("66 083", "66 256", "0 0", "64 0", "255 255", "66 83 16 89 66 84")) {
            assertTrue(replay(found.replace("66 83", pair)).blocks.isEmpty())
        }
    }

    @Test fun oneVisitAndNoUnverifiedEmptyInExport() {
        val v = requireNotNull(MiniFieldVisit.start(plan))
        fun row(value: String, vararg changes: Pair<Int, String>): String {
            val r = replay(value, *changes)
            val lines = listOf("START UTC_EPOCH_MS=123 MODE=fieldRead") +
                (reader.events(plan) + events).map { "2 EVENT " + it } +
                listOf("99 END " + r.outcome.name + " private | SELECTED " + v.journalLabel(plan.title))
            return requireNotNull(MiniFieldVisit.row(lines))
        }
        assertTrue(row(found).endsWith(",C0253"))
        assertTrue(row(empty).endsWith(",EMPTY"))
        assertTrue(row(empty, 15 to "*0").endsWith(",INCOMPLETE"))
        assertFalse(row("*255").endsWith(",EMPTY"))
    }
}
