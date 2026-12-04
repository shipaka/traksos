package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniTextImportTest {
    @Test fun preservesValidTextAndOptionalBom() {
        val text = "SPN 157 FMI 3\r\n"
        assertEquals(text, MiniTextImport.read(text.byteInputStream(), text.length))
        assertEquals(text, MiniTextImport.read(("\uFEFF"+text).byteInputStream(), text.length))
        assertEquals("КамАЗ", MiniTextImport.read("КамАЗ".byteInputStream(),5))
    }
    @Test fun rejectsOversizeEmptyMalformedOrBinaryFiles() {
        val invalid = listOf(
            "123456".toByteArray(), "   ".toByteArray(), byteArrayOf(),
            byteArrayOf(0xC3.toByte(),0x28), byteArrayOf(65,0,66),
            ByteArray(100) { 65 }
        )
        invalid.forEach { bytes ->
            assertTrue(runCatching { MiniTextImport.read(bytes.inputStream(),5) }.isFailure)
        }
    }
    @Test fun acceptsClassicCanLogWithoutChangingBytes() {
        val text = "(1000.000) can0 18FECA03#00FF9D000301FFFF\n"
        val loaded = MiniTextImport.read(text.byteInputStream(),16384)
        assertEquals(text,loaded)
        assertEquals(TruckReviewOutcome.RECORDS,
            TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,loaded).outcome)
    }
}
