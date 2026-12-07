package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniUdsStatusConsistencyTest {
    @Test fun truckAndTrailerShareStatusEvidence(){
        val hex="590249123456C9"
        val trailer=OfflineCaptureReview.reportText(OfflineCaptureReview.parse(hex,false,0))
        val truck=TruckOfflineReview.decode(TruckOfflineProtocol.UDS,hex).details.joinToString("\n")
        val evidence=listOf("Тест выявил сбой: 1","Подтверждённый DTC: 1",
            "Тест не завершён в текущем цикле: 1","Ожидающий DTC: не поддерживается",
            "Запрос индикатора: не поддерживается",
            "В ответе установлены неподдерживаемые биты; они не интерпретируются")
        for(line in evidence){
            assertTrue(trailer,line in trailer)
            assertTrue(truck,line in truck)
        }
    }
    @Test fun pendingResponseIsNotMemoryRefusal(){
        val text=OfflineCaptureReview.reportText(OfflineCaptureReview.parse("7F1978",false,0))
        assertTrue(text.contains("Не означает отказ доступа к памяти"))
        assertTrue(MiniDiagnosticHints.nrc(0x78).isEmpty())
    }
    @Test fun inconsistentReportDoesNotGenerateFlags(){
        val report=OfflineCaptureReview.parse("59024912345649",false,0) as CaptureResult.Report
        val text=OfflineCaptureReview.reportText(report.copy(availabilityMask=0))
        assertTrue(text.contains("Исходные статусные данные не согласованы"))
        assertFalse(text.contains("Тест выявил сбой: 1"))
    }
}
