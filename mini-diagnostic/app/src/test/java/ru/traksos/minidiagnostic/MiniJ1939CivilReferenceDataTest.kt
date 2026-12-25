package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

/** Runs against the pure reference registry; no Android, no ECU I/O. */
class MiniJ1939CivilReferenceDataTest {
    @Test fun addedLabelsAreDistinctAndHaveOnlySourceNotes(){
        val additions=MiniJ1939CivilReference.additions.flatMap { row -> row.families.map{row.maker to it} }
        assertEquals(12,additions.size)
        assertEquals(12,additions.distinct().size)
        for((make,model) in additions){
            val rows=MiniJ1939CivilReference.forModel(make,model)
            assertFalse(rows.isEmpty())
            assertEquals(" · SAE: справка",MiniJ1939CivilReference.selectionNote(make,model))
            assertTrue(MiniJ1939CivilReference.text(make,model).contains("не подтверждает подключение"))
        }
        assertEquals(27,MiniJ1939CivilReference.entries.size)
        assertTrue(MiniJ1939CivilReference.entries.all{it.sources.isNotEmpty() &&
            it.sources.all{url->url.startsWith("https://")} && it.limitation.isNotBlank()})
    }

    @Test fun displayedNotesDoNotTransferBetweenVariants(){
        assertFalse(MiniJ1939CivilReference.text("Xcmg","Hanvan G7").isBlank())
        assertFalse(MiniJ1939CivilReference.text("Xcmg","HANVAN G7").isBlank())
        assertTrue(MiniJ1939CivilReference.text("Xcmg","Hanvan P7").isBlank())
        assertTrue(MiniJ1939CivilReference.text("HOWO","Hanvan G7").isBlank())
        assertTrue(MiniJ1939CivilReference.text("JAC","N75 EV").isBlank())
        assertTrue(MiniJ1939CivilReference.text("Tatra","Force").isBlank())
        assertTrue(MiniJ1939CivilReference.text("JAC","N90X").contains("не равна прежнему ISF3.8"))
        assertTrue(MiniJ1939CivilReference.text("JAC","N90").contains("ОТТС 05.11.2021–17.05.2024"))
    }
}
