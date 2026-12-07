package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesGsIi7155ReferenceTest {
    private val ref=MercedesGsIi7155Reference
    @Test fun exactSourceEditionAndMissingCodes(){
        assertEquals(122,ref.entries.size)
        assertEquals(122,ref.entries.map{it.code}.distinct().size)
        assertEquals(mapOf(43 to 34,44 to 38,45 to 39,46 to 11),ref.entries.groupingBy{it.page}.eachCount())
        assertNull(ref.select(null,932,"3520"))
        assertNull(ref.select(ref.EDITION,963,"3520"))
        assertNull(ref.select(ref.EDITION,932,"GS 20"))
        assertTrue(ref.select(ref.EDITION,932,"3520")!!.meaning.contains("Y39.1"))
        assertTrue(ref.select(ref.EDITION,932,"4443")!!.meaning.contains("B2"))
        val card=MiniFullRepairCatalog.mercedesGsIi(ref.EDITION,932,"3520")!!
        assertTrue(card.checks.any{it.contains("GE2")})
        assertTrue(card.materials.any{it.url.endsWith("#page=44")})
        assertNull(MiniFullRepairCatalog.mercedesGsIi(null,932,"3520"))
    }
    @Test fun dasLabelsAreNotUniversal(){
        assertEquals(53,ref.dasParameters("DAS_04_2009","932.314").size)
        assertEquals(53,ref.parameters.map{it.name}.distinct().size)
        assertTrue(ref.dasParameters("DAS_04_2009","934.032").isEmpty())
        assertTrue(ref.dasParameters(null,"932.314").isEmpty())
        assertTrue(ref.parameters.none{it.name in setOf("MW21","MW22","MW03")})
        assertEquals(32,ref.components.size)
    }
    @Test fun existingGsAndLearnCardsKeepScopedAdvice(){
        val code=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_GS,"4043")!!
        assertTrue(code.checks.any{it.contains("B62")})
        assertTrue(code.measurements.any{it.contains("MW16")})
        val learn=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_GSII_TEACH_930_934,"GS 20")!!
        assertTrue(learn.measurements.any{it.contains("20 В")&&it.contains("8 бар")})
        assertTrue(learn.checks.any{it.contains("не сохраня")||it.contains("не сохранённый")})
        val unrelated=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"0308")!!
        assertFalse(unrelated.materials.any{it.url.contains("1634883905")})
    }
}
