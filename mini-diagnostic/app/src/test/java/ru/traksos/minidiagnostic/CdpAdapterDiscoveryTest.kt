package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class CdpAdapterDiscoveryTest {
    @Test fun recognizesCommonLabels(){
        assertEquals(CdpFamilyHint.AUTOCOM,CdpAdapterDiscovery.hint("Autocom CDP+"))
        assertEquals(CdpFamilyHint.DELPHI,CdpAdapterDiscovery.hint("ds150e"))
        assertEquals(CdpFamilyHint.SNOOPER,CdpAdapterDiscovery.hint("WOW Snooper"))
        assertEquals(CdpFamilyHint.OBDIICAT,CdpAdapterDiscovery.hint("OBDIICAT"))
    }
    @Test fun unknownRemainsUnknown(){
        assertEquals(CdpFamilyHint.UNKNOWN,CdpAdapterDiscovery.hint(null))
        assertEquals(CdpFamilyHint.UNKNOWN,CdpAdapterDiscovery.hint("ELM327"))
        assertEquals(CdpFamilyHint.UNKNOWN,CdpAdapterDiscovery.hint("NOTAUTOCOM"))
        assertEquals(1,CdpAdapterDiscovery.priority("unknown"))
    }
    @Test fun cacheIsOnlyHint(){
        assertTrue(CdpAdapterDiscovery.label("CDP+",false).contains("проверка возможна"))
        assertTrue(CdpAdapterDiscovery.label(null,true).contains("Модель не определена"))
    }
}
