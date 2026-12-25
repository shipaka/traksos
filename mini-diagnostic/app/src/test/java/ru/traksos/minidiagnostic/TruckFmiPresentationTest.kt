package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckFmiPresentationTest {
    private val samples = listOf(20,21,22,30,31)
    private fun hex(fmi:Int) = "00FF6400%02X01FFFF".format(java.util.Locale.ROOT,fmi)
    private fun expected(fmi:Int):String = when(fmi) {
        20 -> "Смещение данных вверх"
        21 -> "Смещение данных вниз"
        22,30 -> "Зарезервировано SAE"
        else -> "Условие неисправности присутствует"
    }
    @Test fun liveAndDirectCardsExposeReferenceWithoutDiagnosis(){
        for(fmi in samples){
            val live = MiniFaultPresentation.j1939(100,fmi,TruckSystem.ENGINE)
            assertEquals("SPN 100 / FMI "+fmi,live.code)
            assertTrue(live.meaning.contains(expected(fmi)))
            assertTrue(live.plain.contains("Точная причина и деталь не установлены"))
            if(fmi in 20..21) assertTrue(live.meaning.contains("редакция SAE для ЭБУ неизвестна"))
            if(fmi in 22..30) assertTrue(live.meaning.contains("вид отказа не определён"))
            val active = MiniFaultPresentation.direct(TruckOfflineProtocol.DM1,hex(fmi),"3").single()
            val stored = MiniFaultPresentation.direct(TruckOfflineProtocol.DM2,hex(fmi),"3").single()
            assertEquals(live.meaning,active.meaning)
            assertEquals(live.meaning,stored.meaning)
            assertTrue(active.status.startsWith("Активная"))
            assertTrue(stored.status.startsWith("Сохранённая"))
            assertEquals(live.meaning,MiniFaultPresentation.serverCode("J1939:100:"+fmi,"").meaning)
        }
    }
    @Test fun offlineDirectAndCaptureKeepRawRecordAndUnknownCount(){
        for(fmi in samples){
            for(protocol in listOf(TruckOfflineProtocol.DM1,TruckOfflineProtocol.DM2)){
                val r = TruckOfflineReview.decode(protocol,hex(fmi),"3")
                assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
                assertEquals(1,r.unknownCount)
                assertEquals(hex(fmi),r.rawHex)
                assertTrue(r.details.any { it.contains(expected(fmi)) && it.contains("FMI "+fmi) })
                assertTrue(r.researchHints.single().token.contains("6400%02X".format(java.util.Locale.ROOT,fmi)))
            }
            val capture = "0 18FECA03 "+hex(fmi).chunked(2).joinToString(" ")
            val r = TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,capture)
            assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
            assertEquals(1,r.unknownCount)
            assertEquals(capture,r.rawCapture)
            assertTrue(r.details.any { it.contains(expected(fmi)) })
        }
    }
    @Test fun importedReportAndLegacyRemainIndependent(){
        for(fmi in samples){
            val c = KamazEngineReport.parse("SPN 100 FMI "+fmi).codes.single()
            assertEquals(fmi,c.fmi)
            assertTrue(KamazEngineReport.describe(c).contains(expected(fmi)))
        }
        for(fmi in 0..31){
            if(fmi !in 20..30) assertEquals(TruckStandardReference.j1939Fmi(fmi),TruckStandardReference.j1939FmiDisplay(fmi))
            else assertNull(TruckStandardReference.j1939Fmi(fmi))
            if(fmi in 15..31) assertNull(TruckStandardReference.j1587Fmi(fmi))
        }
        assertNull(TruckStandardReference.j1939FmiDisplay(-1))
        assertNull(TruckStandardReference.j1939FmiDisplay(32))
    }
}
