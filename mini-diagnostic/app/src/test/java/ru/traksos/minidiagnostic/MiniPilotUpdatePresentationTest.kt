package ru.traksos.minidiagnostic

import org.junit.Assert.assertEquals
import org.junit.Test

class MiniPilotUpdatePresentationTest {
    @Test fun timingDescribesOnlyVersionCheck(){
        assertEquals("Проверка версии: меньше секунды.",miniPilotCheckDuration(999L))
        assertEquals("Проверка версии: 1,0 с.",miniPilotCheckDuration(1000L))
        assertEquals("Проверка версии: 4,4 с.",miniPilotCheckDuration(4352L))
        assertEquals("Проверка версии: 600,0 с.",miniPilotCheckDuration(600_000L))
    }
    @Test fun downloadSizeIsSeparateAndLocalized(){
        assertEquals("меньше 1 МБ",miniPilotDownloadSize(999_999L))
        assertEquals("1,0 МБ",miniPilotDownloadSize(1_000_000L))
        assertEquals("6,4 МБ",miniPilotDownloadSize(6_411_854L))
    }
}
