package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniProfileCanReadTest {
    private val rows = MiniProfileIndex.rows
    private val volvo = "CAN: 500 18DA10F2 18DAF210"
    private val scania = "CAN: 250 18DA17FA 18DAFA17"
    private fun find(q: String) = MiniProfileIndex.find(q)

    @Test fun exactCompletePairs() {
        val mapped = rows.filter { it.canRoute != null }
        assertEquals(247, mapped.size)
        val routes = mapped.groupingBy { it.canRoute }.eachCount()
        assertEquals(158, routes.size)
        assertEquals(60, routes.values.count { it > 1 })
        assertEquals(176, mapped.count { "19 02 FF" in MiniProfileCanRead.services(it) })
        assertEquals(71, mapped.count { it.make == "Scania" })
        assertEquals(77, mapped.count { it.modelNote.isNotBlank() })
        assertEquals(27, find("Рено X43").size)
        assertEquals(38, find("WDB963").size)
        assertTrue(find("Рено X43").all { it.connection.mid == null && "dseries" !in it.name })
        assertTrue(mapped.none { it.card.proof == CardProof.ARCHIVE || it.key.length != 8 })
        assertEquals(7, find(volvo).size)
        assertEquals(3, find(scania).size)
        assertEquals(1, find(scania.replace("250","500")).size)
        assertEquals(2, find("CAN: 500 18DA00F1 18DAF100").size)
        assertEquals(5, find("DID: F1 91").size)
        assertEquals(3, find("did:f181").size)
        assertTrue(find("DID: F187").isEmpty())
        assertEquals(46, rows.count { it.opening.isNotBlank() })
    }

    @Test fun reassembledDataOnly() {
        val msg = "$volvo 59 02 AF 12 34 56 09 AA BB CC 04"
        assertEquals(find(volvo), find(msg))
        val s = requireNotNull(MiniProfileCanRead.read(msg)).summary
        assertTrue("123456" in s && "подтверждена" in s && "AABBCC" in s && "ожидает" in s)
        assertTrue("нет записей" in requireNotNull(MiniProfileCanRead.read("$volvo 5902AF")).summary)
        assertTrue("Ожидается" in requireNotNull(MiniProfileCanRead.read("$volvo 7F 19 78")).summary)
        assertFalse("414243" in requireNotNull(MiniProfileCanRead.read("$volvo 62F18C414243")).summary)
        for (tail in listOf("5902", "59 02 FF 11 22 33", "59020112345608", "5902FF11223300",
            "075902FF11223301", "62F191", "62F19100G", "7F197800", "5700", "14 FF FF FF"))
            assertTrue(tail, find("$volvo $tail").isEmpty())
        assertEquals(3, find("$scania 570100010203040506070809").size)
        assertTrue(find("$scania 57010001").isEmpty())
        assertTrue(find(scania.replace("250","500") + " 5700").isEmpty())
        assertTrue(find("$scania 5A 80 01").isNotEmpty())
        assertTrue(find("CAN: 500 18DAF210 18DA10F2").isEmpty())
        assertTrue(find("CAN: 500 18DA10F2 1CDAF210").isEmpty())
        assertTrue(find("CAN: 500 1F4010F2 1F40F210").isEmpty())
        assertTrue(find("CAN: 250 18DA03F9 18DAF9031").isEmpty())
        assertNull(MiniProfileIndex.event("Volvo", msg))
    }
}
