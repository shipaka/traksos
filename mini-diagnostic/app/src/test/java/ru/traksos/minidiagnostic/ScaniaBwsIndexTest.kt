package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ScaniaBwsIndexTest {
    private val book=ScaniaBwsIndex
    @Test fun exactMessagesUseFullIdAndSender() {
        assertEquals(12,book.sources.size)
        assertEquals(46,book.messages.size)
        assertEquals(46,book.messages.map { it.id }.distinct().size)
        for(m in book.messages){
            assertEquals(m.text,book.describe(m.id.lowercase()))
            assertTrue(m.pgn in 0..65535)
        }
        assertEquals(0xD000,book.messages.single{it.id=="18D0FF17"}.pgn)
        assertTrue("APS" in requireNotNull(book.describe("18FEAE30")))
        assertTrue("ICL" in requireNotNull(book.describe("18FEEA17")))
        assertTrue("SMS" in requireNotNull(book.describe("18FEEA2F")))
        assertTrue("COO" in requireNotNull(book.describe("18FEEF27")))
        assertNull(book.describe("18FEEF00"))
        assertNull(book.describe("18FEFB10"))
        assertNull(book.describe("18FECA64"))
        assertNull(book.describe("18F00400"))
    }
    @Test fun bwsSoftwareIdReportsInterfaceOnly() {
        assertTrue("версии 1" in requireNotNull(book.describe("18FEDA2E#01312AFFFFFFFFFF")))
        assertTrue("версии 2" in requireNotNull(book.describe("18FEDA2E#01322A0000000000")))
        for(head in listOf("FF312A","FE312A","02312A","01312B","01332A"))
            assertTrue("не подтверждена" in requireNotNull(book.describe("18FEDA2E#"+head+"FFFFFFFFFF")))
        assertNull(book.describe("18FEDA00#01312AFFFFFFFFFF"))
    }
    @Test fun bodyworkNeverDecodesLampsAsFaultLists() {
        for(sa in book.sources.keys) {
            val result=requireNotNull(book.describe("18FECA"+sa+"#14FF6E000302FFFF"))
            assertTrue("коды по этому кадру не определяются" in result)
            assertFalse("SPN" in result || "FMI" in result || "Ошибок нет" in result)
            if(sa=="0B")assertTrue("18F0010B" in result && "включена" !in result)
            else assertTrue("Жёлтая лампа · включена · Красная · включена" in result)
        }
        assertTrue("Жёлтая лампа · выключена · Красная · включена" in
            requireNotNull(book.describe("18FECA00#10FFFFFFFFFFFFFF")))
        assertTrue("резерв" in requireNotNull(book.describe("18FECA00#08FFFFFFFFFFFFFF")))
        assertTrue("нет сведений" in requireNotNull(book.describe("18FECA00#FFFFFFFFFFFFFFFF")))
    }
    @Test fun badRowsStayIsolatedAndBounded() {
        for(bad in listOf("18FECA00#","18FECA00#1234","18FECA00#10FFFFFFFFFFFFFF00",
            "X18FECA00","18FEDA2E#01322AFFFFFFFFFQ","18FECA00 00","18FECAFF","18FECB00","18FECA00\n18FECA00"))
            assertNull(book.describe(bad))
        val r=book.review("\n18FECA00\n?\n0CF00400\n")
        assertTrue(r.size==3 && "Нет соответствия" in r[1] && "EEC1" in r[2])
        assertEquals(64,book.review("18FECA00\n".repeat(90)).size)
    }
}
