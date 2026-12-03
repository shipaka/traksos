package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFaultPresentationTest {
    @Test fun knownStandardFieldsAreNotAnOemDiagnosis(){
        val h=MiniFaultPresentation.j1939(100,5,TruckSystem.ENGINE)
        assertEquals("SPN 100 / FMI 5",h.code)
        assertTrue(h.title.contains("масла"))
        assertTrue(h.plain.contains("нельзя"))
    }
    @Test fun missingMappingIsExplicit(){
        val h=MiniFaultPresentation.j1939(524287,20)
        assertTrue(h.title.contains("не расшифрован"))
        assertTrue(h.meaning.contains("не расшифрован"))
        assertNull(h.source)
    }
    @Test fun safetyAdviceForBrakes(){
        assertTrue(MiniFaultPresentation.j1939(789,5,TruckSystem.BRAKES).next.contains("остановитесь"))
    }
    @Test fun directDmDistinguishesActiveAndStored(){
        val a=MiniFaultPresentation.direct(TruckOfflineProtocol.DM1,"00FF64000501","SA 3").single()
        val b=MiniFaultPresentation.direct(TruckOfflineProtocol.DM2,"00FF64000501","3").single()
        assertEquals("SPN 100 / FMI 5",a.code)
        assertTrue(a.status.startsWith("Активная"))
        assertTrue(b.status.startsWith("Сохранённая"))
    }
    @Test fun noCardsForMalformedOrEmptyRecord(){
        assertTrue(MiniFaultPresentation.direct(TruckOfflineProtocol.DM1,"00FF00000000","3").isEmpty())
        assertTrue(MiniFaultPresentation.direct(TruckOfflineProtocol.UDS,"5902FF12",null).isEmpty())
        assertTrue(MiniFaultPresentation.route(AutocomRecordedFormat.UNKNOWN,"00FF64000501","3").isEmpty())
    }
    @Test fun unknownUdsDoesNotBorrowAStandardSpn(){
        val h=MiniFaultPresentation.direct(TruckOfflineProtocol.UDS,"5902FF12345601",null).single()
        assertEquals("123456",h.code)
        assertTrue(h.meaning.contains("не найдена"))
        assertTrue(h.status.startsWith("Активная"))
    }
    @Test fun serverKeyStrictAndUnknownKept(){
        assertEquals("SPN 100 / FMI 5",MiniFaultPresentation.serverCode("J1939:100:5","").code)
        assertEquals("J1939:999999:5",MiniFaultPresentation.serverCode("J1939:999999:5","").code)
    }
}
