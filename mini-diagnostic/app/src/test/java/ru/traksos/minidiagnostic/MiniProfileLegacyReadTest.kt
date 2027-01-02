package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProfileLegacyReadTest {
    private fun find(q: String) = MiniProfileIndex.find(q)
    private fun read(q: String) = requireNotNull(MiniProfileLegacyRead.read("J1587: $q"))

    @Test fun drawingAndVendorBoundaries() {
        val all = find("PID 194")
        assertEquals(290, all.size)
        assertEquals(129, all.count { it.make == "Renault Trucks" && it.legacyNote.isNotEmpty() })
        assertEquals(28, all.count { it.make == "Volvo" && it.legacyNote.isNotEmpty() })
        assertEquals(28, find("Рено G005").size)
        assertEquals(setOf(141), find("Рено G100").mapNotNull { it.connection.mid }.toSet())
        assertEquals(setOf(179), find("Рено G018").mapNotNull { it.connection.mid }.toSet())
        assertEquals(setOf(233), find("Рено G030").mapNotNull { it.connection.mid }.toSet())
        val renault = find("Рено MID130 PSID13")
        val volvo = find("Volvo MID 130 PSID 13")
        assertEquals(6, renault.size)
        assertEquals(4, volvo.size)
        assertTrue(volvo.all { it.name.contains("_ishift_") })
        assertTrue("КОМ" in requireNotNull(MiniProfileLegacyRead.meaning(renault.first(),"PSID",13)))
        assertTrue("цилиндр" in requireNotNull(MiniProfileLegacyRead.meaning(volvo.first(),"PSID",13)).lowercase())
        assertEquals(12, find("Volvo MID150 PSID 3").size)
        assertEquals(11, find("Volvo MID136 PSID 1").size)
        assertEquals(58, find("MID 136 SID 1 FMI 5").size)
        assertEquals(39, find("MID 128 PID 100").size)
        assertTrue(find("MID136 SID1 FMI16").isEmpty())
        assertTrue(find("MID136 SID1 PSID1").isEmpty())
        assertTrue(find("Рено MID 220 PSID 26").isEmpty())
        assertTrue(find("Рено MID 166 PSID 4").isEmpty())
    }

    @Test fun separateComponentSubjectAndSender() {
        val msg = "80 F3 09 88 41 42 2A 54 2A 31 32 33 3B"
        val id = read(msg)
        assertEquals(136,id.target)
        assertTrue("MID 128" in id.title && "AB" in id.title && "123" !in id.title)
        assertEquals(find("MID136"),find("J1587: $msg"))
        assertTrue(read("AC 80 F3 88 59").codes.isEmpty())
        assertEquals(136,read("88 ea 02 41 42 09").target)
        assertTrue(find("J1587: 88 c2 02 01 b5 fe").isEmpty())
        assertTrue(find("J1587: 88 c2 00 b7").isEmpty())
    }

    @Test fun cdpCannotInferSource() {
        val line = "*194 3 1 181 3"
        assertTrue(find(line).isEmpty())
        assertEquals(find("MID136"),find("MID136 $line"))
        val result = requireNotNull(MiniProfileLegacyRead.cdp("MID 136 $line"))
        assertTrue("вручную" in result.title)
        assertEquals(3,result.codes.single().occurrence ?: -1)
        assertNull(MiniProfileLegacyRead.cdp("MID 136 *194 2 1 181"))
        assertNull(MiniProfileLegacyRead.cdp("MID 136 *194 3 01 B5 03"))
    }

    @Test fun tableStatusAndSections() {
        val v = find("MID136").first()
        val decoded = read("88 C2 05 01 B5 03 02 74 82")
        val text = decoded.lines(v)
        assertTrue("слева" in text && "справа" in text && "FMI 5" in text && "счётчик 3" in text)
        assertTrue(decoded.codes.first().active && !decoded.codes.last().active)
        assertTrue(decoded.lines(find("MID150").first()).isEmpty())
        assertTrue("PID 257" in read("88 C2 02 01 04 AF").lines(v))
        val a = "88 C0 11 C2 10 12 01 35 01 35 01 35 01 35 01 35 01 35 01 35 49"
        val b = "88 C0 06 C2 11 01 35 01 35 73"
        assertEquals(9,read("$a + $b").codes.size)
        assertTrue(find("J1587: $b + $a").isEmpty())
        assertTrue(find("J1587: $a + " + b.replace("88","89").replace("73","72")).isEmpty())
        assertTrue(find("J1587: $a").isEmpty())
    }
}
