package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class AutocomUsbTopologyTest {
    @Test fun distinguishesTwoInputEndpoints(){
        val s=AutocomUsbTopology.render(listOf(UsbInterfaceDescriptor(0,0,255,
            listOf(UsbEndpointDescriptor(0x81,2,64),UsbEndpointDescriptor(0x82,2,64),UsbEndpointDescriptor(2,2,64)))))
        assertTrue(s.contains("EP 0x81 IN bulk"))
        assertTrue(s.contains("EP 0x82 IN bulk"))
        assertTrue(s.contains("EP 0x02 OUT bulk"))
        assertTrue(s.contains("descriptor only"))
    }
}
