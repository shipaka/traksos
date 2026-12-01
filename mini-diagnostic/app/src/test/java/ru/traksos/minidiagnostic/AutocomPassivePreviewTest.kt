package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class AutocomPassivePreviewTest {
    @Test fun fragmentedBytesPreserveOrderAndUnsignedValues() {
        val rx = AutocomPassiveRx()
        rx.accept(byteArrayOf(0x2a, 0x43, 0x44), 2)
        rx.accept(byteArrayOf(0x00, 0xff.toByte(), 0x0d))
        assertEquals("2A 43 00 FF 0D", rx.hexPreview())
        assertEquals(5, rx.summary().bytes)
        assertFalse(rx.previewTruncated())
    }

    @Test fun previewIsBoundedWithoutChangingReceiveLimit() {
        val rx = AutocomPassiveRx()
        rx.accept(ByteArray(AutocomPassiveRx.MAX_BYTES + 20) { 0x41 })
        assertEquals(AutocomPassiveRx.MAX_BYTES, rx.summary().bytes)
        assertTrue(rx.summary().limitReached)
        assertEquals(AutocomPassiveRx.PREVIEW_BYTES, rx.hexPreview().split(" ").size)
        assertTrue(rx.previewTruncated())
        val before = rx.hexPreview()
        rx.accept(byteArrayOf(0x42))
        assertEquals(before, rx.hexPreview())
    }

    @Test fun emptyInputDoesNotInventData() {
        val rx = AutocomPassiveRx()
        assertEquals("", rx.hexPreview())
        assertFalse(rx.previewTruncated())
        assertEquals(0, rx.summary().bytes)
    }
}
