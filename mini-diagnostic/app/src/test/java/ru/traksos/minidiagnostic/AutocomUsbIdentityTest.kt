package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class AutocomUsbIdentityTest {
    @Test fun exactPublicIdOnly(){
        assertEquals(UsbVciCandidate.DOCUMENTED_CDP,AutocomUsbIdentity.classify(0x0403,0xD6DA))
        assertEquals(UsbVciCandidate.GENERIC_FTDI,AutocomUsbIdentity.classify(0x0403,0x6001))
        assertEquals(UsbVciCandidate.OTHER,AutocomUsbIdentity.classify(0x1234,0xD6DA))
    }
    @Test fun requiresInAndOutOnSameInterface(){
        assertTrue(AutocomUsbIdentity.hasCandidatePipe(listOf(UsbBulkShape(1,1))))
        assertFalse(AutocomUsbIdentity.hasCandidatePipe(listOf(UsbBulkShape(1,0),UsbBulkShape(0,1))))
        assertFalse(AutocomUsbIdentity.hasCandidatePipe(listOf(UsbBulkShape(2,1))))
    }
    @Test fun ambiguousInterfacesRejected(){
        assertFalse(AutocomUsbIdentity.hasCandidatePipe(listOf(UsbBulkShape(1,1),UsbBulkShape(1,1))))
        assertTrue(AutocomUsbIdentity.hasCandidatePipe(listOf(UsbBulkShape(0,0),UsbBulkShape(1,1))))
    }
    @Test fun reportUsesOnlyNumericDescriptors(){
        val report=AutocomUsbIdentity.report(0x0403,0xD6DA,listOf(UsbBulkShape(1,1)))
        assertTrue(report.contains("0403:D6DA"))
        assertTrue(report.contains("IN=1, OUT=1"))
    }
    @Test fun formatsUsbId(){
        assertEquals("0403",AutocomUsbIdentity.hex(0x403))
        assertEquals("D6DA",AutocomUsbIdentity.hex(0xD6DA))
    }
}
