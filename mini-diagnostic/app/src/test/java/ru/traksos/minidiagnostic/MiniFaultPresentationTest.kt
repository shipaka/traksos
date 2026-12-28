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
    @Test fun decodingSourceDoesNotAssertRepairAvailability(){
        val raw=MiniFaultPresentation.unknown("123456","Статус не установлен")
        assertEquals("123456",raw.code)
        assertEquals("Источник расшифровки не указан.",raw.decodingSourceLabel)
        assertEquals(raw.decodingSourceLabel,raw.copy(source="  ").decodingSourceLabel)
        assertEquals("Справочник ЭБУ",raw.copy(source="Справочник ЭБУ").decodingSourceLabel)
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
    @Test fun spnBoundsAndRevisionDependentOemRangeStayDistinct(){
        val unknown=MiniFaultPresentation.j1939(516095,5)
        assertTrue(unknown.title.contains("общем справочнике"))
        for(n in listOf(516096,520191)){
            val h=MiniFaultPresentation.j1939(n,5)
            assertTrue(h.title.contains("может быть фирменным"))
            assertTrue(h.title.contains("редакция SAE"))
            assertNull(h.source)
        }
        for(n in listOf(520192,524286)){
            val h=MiniFaultPresentation.j1939(n,5)
            assertTrue(h.title.startsWith("Фирменный SPN"))
            assertTrue(h.title.contains("производителя ЭБУ"))
            assertNull(h.source)
            assertTrue(h.plain.contains("Точная причина"))
        }
        for(n in listOf(-1,0,524287,524288)){
            val h=MiniFaultPresentation.j1939(n,5)
            assertTrue(h.title.contains("не расшифрован"))
            assertFalse(h.title.contains("общем справочнике"))
            assertNull(h.source)
        }
        assertTrue(MiniFaultPresentation.j1939(null,5).title.contains("не определён"))
        assertTrue(MiniFaultPresentation.j1939(100,32).meaning.contains("не расшифрован"))
        assertTrue(MiniFaultPresentation.serverCode("J1939:520192:5","").title.startsWith("Фирменный SPN"))
    }
    @Test fun nonzeroSpnZeroRecordStaysRawButNeverLooksLikeKnownParameter(){
        for(protocol in listOf(TruckOfflineProtocol.DM1,TruckOfflineProtocol.DM2)){
            val h=MiniFaultPresentation.direct(protocol,"00FF00000301","3").single()
            assertEquals("SPN 0 / FMI 3",h.code)
            assertTrue(h.title.contains("назначение не подтверждено"))
            assertTrue(h.plain.contains("Точная причина"))
        }
    }
}
