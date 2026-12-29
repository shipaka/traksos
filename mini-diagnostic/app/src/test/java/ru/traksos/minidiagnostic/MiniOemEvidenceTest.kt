package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import ru.traksos.minidiagnostic.MiniOemEvidence.Result

class MiniOemEvidenceTest {
    private val db = MiniOemEvidence
    private fun answer(tx: String, data: String, group: String = "kd") =
        db.review(db.rows.single { it.group == group && it.tx == tx }, data)

    @Test fun distinctReadTemplatesAndExecutions() {
        val x = db.rows.filter { it.group.startsWith("g") }
        assertEquals(14, x.map { it.group }.distinct().size)
        assertEquals(187, x.size)
        assertEquals(173, x.map { it.header + it.tx }.distinct().size)
        assertEquals(x.size, x.distinctBy { Triple(it.group, it.header, it.tx) }.size)
        assertTrue(x.all { it.profile.url.startsWith("https://www.scangauge.com/") })
        for (r in x) {
            assertTrue(r.tx.startsWith("21") || r.tx.startsWith("22"))
            assertEquals((if (r.tx.startsWith("21")) "61" else "62") + r.tx.substring(2, minOf(6, r.tx.length)), r.rx)
            assertEquals(Result.INVALID, db.review(r, r.rx).result)
            assertEquals(Result.HEADER, db.review(r, r.rx + "01").result)
            assertEquals(Result.PENDING, db.review(r, "7F" + r.tx.take(2) + "78").result)
        }
    }

    @Test fun variantsStaySeparate() {
        assertEquals("C410F1", db.search("221310","g6").single().header)
        assertEquals("07E0", db.search("221310","g7").single().header)
        assertEquals("07E1", db.search("2190","g4").single().header)
        assertEquals("5AF1", db.search("220290","g1").single().header)
        assertTrue(db.search("220290","g9").isEmpty())
        assertEquals("g0", db.search("7E0 22 81 F9").single().group)
        assertTrue(db.search("F478","g2").single().name.contains("выхлопа 4"))
        assertEquals(Result.INVALID, answer("2281F9", "62 81 FA 00", "g0").result)
    }

    @Test fun splitTrailerAndJ1939Namespaces() {
        assertEquals(3, db.rows.count { it.group == "tt" && it.tx.startsWith("22") })
        assertEquals(Result.HEADER, answer("22F001","62 F0 01 04","tt").result)
        assertEquals(Result.INVALID, answer("22F001","62 F0 02 04","tt").result)
        assertEquals("FU 03 · EBS", db.unitLabel(3))
        assertTrue(db.unitLabel(0x55).contains("без расшифровки"))
        assertEquals("Подъёмная ось", db.search("fu 09").single().name)
        assertTrue(db.search("SA 151").single().hint.contains("125"))
        val senders = db.search("18FECAD1")
        assertEquals(2, senders.size)
        assertTrue(senders.single { it.group == "nav" }.name.contains("Safety Direct"))
        assertTrue(senders.single { it.group == "dt" }.name.contains("Камера"))
        assertEquals(senders, db.search("sa 209"))
        assertEquals(senders, db.search("SA 0xd1"))
        assertEquals(senders, db.search("18FECBD1"))
        assertTrue(db.byDmId(0x18F004D1L).isEmpty())
        assertTrue(db.byDmId(0x38FECAD1L).isEmpty())
        assertTrue(db.byDmId(0x19FECAD1L).isEmpty())
        assertTrue(db.byDmId(0x18FECAFFL).isEmpty())
    }

    @Test fun boschSessionAndEcho() {
        val ids = db.rows.filter { it.group == "kw" && it.tx.startsWith("1A") }
        assertEquals(26, ids.size)
        assertTrue(ids.none { it.tx in setOf("1A88","1A8D") })
        assertEquals(Result.SESSION, answer("1081","50 81","kw").result)
        assertEquals(Result.SESSION, answer("3E01","7E","kw").result)
        assertEquals(Result.INVALID, answer("3E01","7E 00","kw").result)
        assertEquals(Result.INVALID, answer("1A92","5A 91 03","kw").result)
        assertEquals(Result.INVALID, answer("1A99","5A 99 32 12 23","kw").result)
        assertEquals(Result.HEADER, answer("1A99","5A 99 01 12 23","kw").result)
        assertEquals(Result.INVALID, answer("1A8A","5A 8A 03","kw").result)
        assertEquals(Result.HEADER, answer("1A8A","5A8A" + "00".repeat(8),"kw").result)
        assertFalse(answer("1A90","5A9041424344","kw").text.contains("41424344"))
    }

    @Test fun boschStatusAndCount() {
        val result = answer("1800FF00", "58 02 01 23 E4 39 99 28")
        assertEquals(Result.FAULTS, result.result)
        assertEquals(listOf("P0123", "P3999"), result.faults.map { it.code })
        val first = result.faults.first()
        assertTrue(first.lampConfigured)
        assertTrue(first.origin.contains("KWP2000"))
        assertEquals("подтверждена, присутствует", first.state)
        assertEquals("нет сигнала", first.detail)
        assertEquals("подтверждена, отсутствует", result.faults.last().state)
        assertEquals(Result.FAULTS, answer("18000000","58 00").result)
        assertEquals(Result.REFUSED, answer("1800FF00","7f1822").result)
        assertEquals(Result.PENDING, answer("1800FF00","7f1878").result)
        for (bad in listOf("", "58", "58 00 FF", "58 01", "58010123", "5801001B04",
            "5801000004", "5801400004", "5700", "7F1A22", "7F187800", "*1", "5800A", "58GG"))
            assertEquals(bad, Result.INVALID, answer("1800FF00",bad).result)
    }
}
