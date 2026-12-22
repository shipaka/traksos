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
    @Test fun automaticChoiceIsUniqueAndNeverFallsBackToUnknown(){
        assertEquals(1,CdpAdapterDiscovery.automaticIndex(listOf("Headphones","OBDIICAT","ELM327")))
        assertNull(CdpAdapterDiscovery.automaticIndex(listOf("Headphones","ELM327",null)))
        assertNull(CdpAdapterDiscovery.automaticIndex(listOf("Autocom CDP+","Delphi DS150E")))
        assertNull(CdpAdapterDiscovery.automaticIndex(listOf("CDP+","CDP+")))
        assertNull(CdpAdapterDiscovery.automaticIndex(emptyList()))
    }
    @Test fun cacheIsOnlyHint(){
        assertTrue(CdpAdapterDiscovery.label("CDP+",false).contains("проверка возможна"))
        assertTrue(CdpAdapterDiscovery.label(null,true).contains("Модель не определена"))
    }

    @Test fun renamedDeviceRequiresSameExplicitSelectionAndBond(){
        val a="A1:B2:C3:D4:E5:F6"
        val b="C1:B2:C3:D4:E5:F6"
        for(label in listOf(null,"Грузовой сканер","BT-01")){
            assertTrue(CdpAdapterDiscovery.eligible(label,a,a,true))
            assertFalse(CdpAdapterDiscovery.eligible(label,a,b,true))
            assertFalse(CdpAdapterDiscovery.eligible(label,a,null,true))
            assertFalse(CdpAdapterDiscovery.eligible(label,a,a,false))
        }
        for(invalid in listOf(null,"","02:00:00:00:00:00","00:00:00:00:00:00","broken"))
            assertFalse(CdpAdapterDiscovery.eligible(null,invalid,invalid,true))
        assertTrue(CdpAdapterDiscovery.eligible("CDP+",a,null,true))
        assertFalse(CdpAdapterDiscovery.eligible("CDP+",a,a,false))
    }
}
