package ru.traksos.minidiagnostic

import java.time.LocalDate
import org.junit.Test
import org.junit.Assert.*

class MercedesAtegoMrFrWiringReferenceTest {
    private val ref=MercedesAtegoMrFrWiringReference
    private val mr=MercedesAtegoMrFrWiringReference.System.MR
    private val fr=MercedesAtegoMrFrWiringReference.System.FR
    private fun d(s:String)=LocalDate.parse(s)
    @Test fun exactMrDateBoundaries(){
        val dates=listOf("1999-02-28","1999-03-01","2001-04-30","2001-05-01","2003-02-28","2003-03-01")
        val coords=listOf("39M","40M","40M","42M","42M","45L")
        for((date,coordinate) in dates.zip(coords)){
            assertEquals(coordinate,ref.candidates(970,904,d(date),mr).single().coordinates["B65"])
        }
    }
    @Test fun frSheetsAndUnknownScope(){
        assertEquals(setOf(1,2),ref.candidates(972,906,d("2002-01-01"),fr).map{it.sheet}.toSet())
        assertEquals("pe3035w200160ac",ref.candidates(972,906,d("2003-08-31"),fr).single().id)
        assertEquals("pe3035w200160ad",ref.candidates(972,906,d("2003-09-01"),fr).single().id)
        assertTrue(ref.candidates(974,904,d("2002-01-01"),mr).isEmpty())
        assertTrue(ref.candidates(950,906,d("2002-01-01"),mr).isEmpty())
        assertTrue(ref.candidates(970,904,null,mr).isEmpty())
        assertTrue(ref.candidates(970,904,d("1999-01-01"),fr).isEmpty())
    }
    @Test fun existingCardsGetConditionalSourcesOnly(){
        val m=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"0308")!!
        assertTrue(m.materials.any{it.url.endsWith("pe0715w200260ac")})
        assertTrue(m.checks.any{it.contains("не распиновка")})
        assertFalse(m.originalPageReviewed)
        val f=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_FR,"3130")!!
        assertTrue(f.materials.any{it.url.endsWith("pe3035w200160bb")})
        assertFalse(f.originalPageReviewed)
        val bs=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_BS,"0260")!!
        assertFalse(bs.materials.any{it.url.contains("pe0715w200260")})
    }
}
