package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniOemLabelIndexTest {
    private fun find(q: String) = MiniOemLabelIndex.find(q)

    @Test fun exactLabelsAndNoTransmission() {
        val notes = MiniOemLabelIndex.rows
        assertEquals(459, notes.distinct().size)
        val numbers = notes.mapNotNull { it.number }
        assertEquals(97, numbers.size)
        assertEquals(numbers.size, numbers.distinct().size)
        for (n in numbers) {
            assertEquals(n, find(n).single().identifier)
            assertNull(MiniProfileIndex.event("Volvo",n))
        }
        assertEquals("KWP2000",find("446 004 612 0").single().detail)
        assertEquals("ISO 9141",find("4460046160").single().detail)
        assertEquals("SAE J1587",find("4460046080").single().detail)
        assertEquals("UDS ISO 14229",find("4460038270").single().detail)
        assertTrue("KWP2000" in find("4460046470").single().detail)
        assertTrue(find("4460037080").isEmpty())
        assertTrue(find("44460046120").isEmpty())
        assertTrue(find("446004612").isEmpty())
        assertEquals("EB+ Gen3",find("823-034-101").single().system)
        assertTrue(find("Haldex EB+ Gen3").all { it.scope.startsWith("Haldex") })
        assertEquals(10,find("Haldex EB+ Gen3").size)
        assertTrue(find("CAN: 500 18DA10F2 18DAF210").isEmpty())
        assertTrue(find("").isEmpty())
        assertEquals(601,MiniProfileIndex.find("").size)
    }

    @Test fun keepAlternativesAndScopesDistinct() {
        assertEquals(setOf("KWP","UDS"),find("FAW J6P Xichai EDC17 CV44").map { it.detail }.toSet())
        assertEquals(setOf("KWP","UDS"),find("Isuzu ELF EBS 5.X").map { it.detail }.toSet())
        assertEquals(setOf("K-line","CAN"),find("MAN TGX EBS 5").map { it.detail }.toSet())
        assertEquals(12,find("Ситрак C7H").size)
        assertEquals(30,find("МАЗ").size)
        assertTrue(find("МАЗ").none { "КамАЗ" in it.scope })
        assertEquals(3,find("Isuzu ELF EBS 5X").size)
        assertEquals(4,find("КамАЗ 5490").size)
        assertEquals(1,find("КамАЗ 54901 213.3867000").size)
        assertEquals(2,find("Скания MS6.2").size)
        assertEquals(1,find("Scania 94 Allison").size)
        assertTrue(find("Scania 114 Allison").isEmpty())
        assertTrue(find("Isuzu TK4").single().source == "usb")
        assertEquals(8,find("Scania 2011").size)
        assertEquals(7,find("Actros MP3").count { it.source == "journal" })
    }

    @Test fun partNumberNeedsTheRightIdentifierAndReply() {
        fun part(did: String, data: String): String? {
            val p = "UDS: 500 7E0 22$did > 7E8 62$did$data"
            return requireNotNull(MiniProfileExchange.read(p)).part
        }
        val value = "34343630303436313230"
        for (did in listOf("F187","F191","F192")) assertEquals("4460046120",part(did,value))
        assertNull(part("F188",value))
        assertNull(part("F187",value+"30"))
        assertNull(part("F187","00"+value))
        assertNull(part("F187","343436303034363132"))
        assertTrue("записей в выборке 0" in requireNotNull(
            MiniProfileExchange.read("KWP: 8310F017FFFF98 > 82F0105700D9")).text)
    }

    @Test fun archiveIdentifiersDoNotSelectAProfile() {
        assertEquals(11,find("Actros MP3").count { it.source == "mpPart" })
        assertEquals(setOf("32","98","BA"),find("A0014461258").map { it.system.take(2) }.toSet())
        assertEquals(3,find("001 446 12 58").size)
        assertEquals(14,find("Scania PGR").count { it.source == "scPart" })
        assertEquals("2057081",find("Scania PGR HPI").single().identifier)
        assertEquals("2149121",find("Scania PGR PDE").single().identifier)
        assertNull(MiniOemLabelIndex.byPart("0014461258"))
        assertNull(MiniOemLabelIndex.byPart("1851677"))
    }

    @Test fun seriesNumbersAreNotFragmentsOfAnArchiveIdentifier() {
        for (series in listOf("94", "114")) {
            val hits = find("Скания $series")
            assertTrue(hits.isNotEmpty())
            assertTrue(hits.all { it.scope == "Scania $series" })
        }
        assertEquals(15,find("Scania 94").size)
        assertTrue(find("001446125").isEmpty())
        assertTrue(find("Actros 001446125").isEmpty())
        assertEquals("1943618",find("1943618").single().identifier)
        assertEquals(3,find("A 001 446 12 58").size)
    }

    @Test fun wiringIsNotAnEcuAddress() {
        assertTrue("KWP по CAN" in find("MAN A590").single().detail)
        assertTrue("A403" in find("MAN ECAS2 FFR").single().detail)
        assertEquals(2,find("Isuzu B-79/7").size)
        assertTrue("Class 2" in find("NQR75 EHCU").single().detail)
        assertEquals("B31 / J105",find("Isuzu J105").single().identifier)
        assertTrue("нет данных" in find("18CEC8E8").single().detail)
        assertTrue(find("18CEC8E8").single().number == null)
        assertTrue(find("MAN X2544").all { it.number == null })
    }
}
