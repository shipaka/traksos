package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class AutocomMetadataTest {
    @Test fun repliesRequireContextAndCompleteDelimiter() {
        assertEquals(MetadataValue.Text("CDP+"),AutocomMetadata.parse(MetadataField.DEVICE,"*CDP+\r"))
        assertEquals(MetadataValue.Text("001622"),AutocomMetadata.parse(MetadataField.FIRMWARE_CANDIDATE,"*001622\r"))
        assertEquals(MetadataValue.Voltage(1362),AutocomMetadata.parse(MetadataField.SUPPLY,"*0 1362\r"))
        assertNull(AutocomMetadata.parse(MetadataField.SUPPLY,"*0 1362"))
        assertNull(AutocomMetadata.parse(MetadataField.DEVICE,"*1622\r"))
        assertNull(AutocomMetadata.parse(MetadataField.SUPPLY,"*0 9999\r"))
    }
    @Test fun fragmentedAndCoalescedReplies() {
        val f = AutocomReplyFramer()
        assertTrue(f.feed("*CD".toByteArray()).isEmpty())
        assertEquals(listOf("*CDP+\r","*0 1362\r"),f.feed("P+\r*0 1362\r*16".toByteArray()))
        assertEquals(listOf("*1622\r"),f.feed("22\r".toByteArray()))
    }
    @Test fun rejectInvalidAndOversizedThenRecover() {
        val f = AutocomReplyFramer()
        assertEquals(listOf("*CDP+\r"),f.feed(("*"+"x".repeat(65)+"\r*CDP+\r").toByteArray()))
        assertTrue(f.feed(byteArrayOf(42,0,13)).isEmpty())
        assertTrue(f.feed("noise\r".toByteArray()).isEmpty())
    }
}
