package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniIsuzuJ1939ReferenceTest {
    @Test fun allDocumentLabelsExistWithoutAddingFamilies() {
        val families=TruckCatalog.candidates.single{it.maker=="Isuzu"}.families
        val rows=MiniIsuzuJ1939Reference.entries
        assertEquals(15, rows.size)
        assertTrue(rows.all{it.make=="Isuzu" && it.models.isNotEmpty() && it.models.all{m->m in families}})
        assertTrue(rows.all{it.sources.isNotEmpty() && it.sources.all{s->s.startsWith("https://")} && it.limitation.isNotBlank()})
    }
    @Test fun modelLookupIsMakeScopedAndExact() {
        assertTrue(MiniIsuzuJ1939Reference.forModel("Isuzu","Nqr").isNotEmpty())
        assertEquals(MiniIsuzuJ1939Reference.forModel("Isuzu","NQR"),MiniIsuzuJ1939Reference.forModel("Isuzu","Nqr"))
        assertTrue(MiniIsuzuJ1939Reference.forModel("Isuzu","NQR999").isEmpty())
        assertTrue(MiniIsuzuJ1939Reference.forModel("Scania","NQR").isEmpty())
    }
    @Test fun technicalDistinctionsRemainExplicit() {
        val rows=MiniIsuzuJ1939Reference.entries
        val n2008=rows.single{it.period.startsWith("MY2008, руководство 4HK1")}
        assertTrue(n2008.finding.contains("6H/14L") && n2008.finding.contains("контакт 7") && n2008.finding.contains("контакт 2"))
        assertTrue(n2008.limitation.contains("не доказывает SAE"))
        val fms=rows.single{it.configuration.contains("Body Builder")}
        assertTrue(fms.limitation.contains("НЕ штатный диагностический OBD"))
        assertTrue(rows.single{it.period.startsWith("MY2021")}.limitation.contains("Не переносить на дизель"))
    }
}
