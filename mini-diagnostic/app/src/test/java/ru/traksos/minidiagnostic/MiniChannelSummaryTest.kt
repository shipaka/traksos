package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniChannelSummaryTest {
    private fun summary(make:String,model:String,year:Int)=
        miniChannelSummary(TruckCandidate(make,listOf(model)),model,year)

    @Test fun independentLinksAndUnknowns(){
        val vn=summary("Volvo","VN",2023)
        assertTrue(vn.contains("C/D") && vn.contains("F/G"))
        assertTrue(vn.contains(CdpJ1939Route.CAN_3_11_250.label))
        assertFalse(summary("Volvo","FH",2023).contains("DL10"))
        val t=summary("Kenworth","T680",2020)
        assertTrue(t.contains("C/D") && t.contains("F/G"))
        assertFalse(summary("Kenworth","T680",2015).contains("Отдельный вариант"))
        assertTrue(summary("DAF","XF",2020).contains("не установлены"))
    }

    @Test fun everyPilotDisplaysItsOwnRouteAndRejectsOtherYears(){
        for(p in MiniPilotJ1939.profiles){
            assertTrue(summary(p.make,p.label,p.years.first).contains(p.route.label))
            assertEquals("Вне диапазона профиля",summary(p.make,p.label,p.years.first-1))
        }
    }
}
