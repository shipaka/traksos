package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniCivilOemReferenceNextTest {
    @Test fun sixNewSourcesAreScopedAndReferenceOnly() {
        val rows=MiniCivilOemReferenceNext.entries
        assertEquals(6,rows.size)
        assertTrue(rows.all{it.period.contains("не MY") && it.limitation.contains("DM1/DM2") && it.sources.all{url->url.startsWith("https://")} })
        assertTrue(rows.flatMap{it.sources}.none{it.contains("scanmatik",ignoreCase=true)})
        assertTrue(MiniJ1939CivilReference.entries.containsAll(rows))
    }
    @Test fun ordinaryCivilPickerShowsCorrectExactEvidence() {
        for((make,model) in listOf("МАЗ" to "4371","МАЗ" to "4570","МАЗ" to "5440","МАЗ" to "6430","ГАЗ" to "ГАЗель NN")){
            assertTrue(MiniJ1939CivilReference.forModel(make,model).any{it in MiniCivilOemReferenceNext.entries})
            assertEquals(" · SAE: справка",MiniJ1939CivilReference.selectionNote(make,model))
            assertTrue(MiniJ1939CivilReference.text(make,model).contains("не подтверждает подключение"))
        }
        assertFalse(MiniJ1939CivilReference.forModel("МАЗ","4371W2").any{it in MiniCivilOemReferenceNext.entries})
        assertFalse(MiniJ1939CivilReference.forModel("ГАЗ","Соболь NN").any{it in MiniCivilOemReferenceNext.entries})
        assertFalse(MiniJ1939CivilReference.forModel("ГАЗ","ГАЗель NEXT").any{it in MiniCivilOemReferenceNext.entries})
        assertTrue(MiniJ1939CivilReference.text("ГАЗ","ГАЗель NN").contains("H2/L10 POWERTRAIN"))
        assertTrue(MiniJ1939CivilReference.text("ГАЗ","ГАЗель NN").contains("H6/L14 Diagnostic"))
        assertTrue(MiniJ1939CivilReference.text("МАЗ","5440").contains("CAN H6/L14"))
    }
}
