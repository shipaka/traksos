package ru.traksos.minidiagnostic

import org.junit.Assert.assertEquals
import org.junit.Test

class MiniOemCodeDisplayTest {
    @Test fun rawScaniaRecordKeepsCodeAndAllBytes() {
        val raw="Код 4106\nЗапись HEX 10 0A E7 01 20 09 0A 0C 58 29"
        val display=miniOemCodeDisplay(raw)
        assertEquals("Код 4106\nРасшифровка отсутствует\nЗапись HEX 10 0A E7 01 20 09 0A 0C 58 29",display)
        assertEquals("Код 4106 · Расшифровка отсутствует",display.lineSequence().take(2).joinToString(" · "))
    }

    @Test fun actrosCodeAndGmMetadataRemainVisible() {
        assertEquals("Код B223\nРасшифровка отсутствует",miniOemCodeDisplay("Код B223"))
        assertEquals("Код 4044\nРасшифровка отсутствует\nGM · запись HEX 40 44 00 01 02 03 04 05 06",
            miniOemCodeDisplay("Код 4044\nGM · запись HEX 40 44 00 01 02 03 04 05 06"))
    }

    @Test fun existingDescriptionsAndStatusesAreNotRelabeled() {
        for(raw in listOf("Код 576\nКнопка INFO","Код 4106\nРасшифровка отсутствует",
            "SPN 100 FMI 1","Ошибок нет","Нет ответа","Код 681\nЗапись HEX 02 A9\nОписание из ТехБазы","")) {
            assertEquals(raw,miniOemCodeDisplay(raw))
        }
    }
}
