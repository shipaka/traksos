package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckOemSpnReferenceTest {
    @Test fun allNewFactualLabelsAreUniqueAndRemainSourceScoped(){
        val rows=TruckOemSpnReference.entries
        assertEquals(216,rows.size)
        assertEquals(rows.size,rows.map{it.spn}.distinct().size)
        assertTrue(rows.all{it.source.startsWith("https://") && it.unit==null && it.scope.contains("применимость и точная причина не подтверждены")})
        assertTrue(rows.all{!TruckStandardReference.hasBaseSpn(it.spn) && TruckSpnExtension.find(it.spn)==it})
        assertEquals(TruckSpnExtension.entries.size,TruckSpnExtension.entries.map{it.spn}.distinct().size)
        // count actual distinct across the core and extension, not a row count
        assertEquals(704,(1..524286).count{TruckStandardReference.spn(it)!=null})
        assertTrue(TruckStandardReference.spn(4216)!!.contains("штока переключения D назад"))
        assertFalse(TruckStandardReference.spn(4216)!!.contains("заднего хода"))
        assertEquals(TruckSystem.BRAKES,TruckSpnExtension.find(1059)?.system)
        assertTrue(TruckStandardReference.spn(6653)!!.contains("холодном пуске"))
        assertNull(TruckOemSpnReference.entries.firstOrNull{it.spn==609})
        assertTrue(TruckStandardReference.spn(767)!!.contains("выключателя направления заднего хода"))
        assertEquals(TruckSystem.UNKNOWN,TruckSpnExtension.find(3511)?.system)
        assertEquals(TruckSystem.UNKNOWN,TruckSpnExtension.find(3512)?.system)
        assertTrue(TruckStandardReference.spn(1071)!!.contains("второй ступенью"))
    }
    @Test fun genericLiveAndOfflineShowReferenceButDoNotInferOemFmiPairs(){
        // OEM 4216 is sourced; FMI 11 is not treated as an OEM pair.
        val h=MiniFaultPresentation.j1939(4216,11)
        assertTrue(h.title.contains("название из OEM-источника"))
        assertTrue(h.meaning.contains("Причина отказа не определена"))
        assertTrue(h.plain.contains("Точная причина и деталь не установлены"))
        assertTrue(h.source!!.contains("Не переносить фирменные сочетания SPN/FMI"))
        val reply=CdpJ1939Reply.Data(listOf(
            CdpJ1939EcuReply(1,emptyList(),listOf(CdpJ1939DtcCandidate(4216,11,1)),0)),0)
        val block=miniScanRows(CdpJ1939Route.CAN_6_14_250,reply,reply,true,false).single()
        assertEquals(2,block.codes.size)
        assertTrue(block.codes[0].startsWith("Активная") && block.codes[1].startsWith("Сохранённая"))
        assertTrue(block.codes.all{it.contains("название из OEM-источника")})
        assertFalse(block.complete)
        val report=j1939FaultRows(CdpEmissionRead.DM1,reply)
        assertTrue(report.any{it=="SPN 4216 FMI 11 OC 1 (кандидат)"})
        assertTrue(report.any{it.contains("название из OEM-источника")&&it.contains("не диагноз")})
        val review=TruckOfflineReview.decode(TruckOfflineProtocol.DM2,"00 FF 78 10 0B 01 FF FF","3")
        assertEquals(TruckReviewOutcome.RECORDS,review.outcome)
        assertTrue(review.details.any{it.contains("Соленоид перемещения штока")})
        assertTrue(review.details.any{it.contains("применимость и точная причина не подтверждены")})
        assertEquals(1,review.unknownCount)
    }
}
