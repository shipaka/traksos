package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesAgsGe1ReferenceTest {
    private val ref=MercedesAgsGe1Reference
    private val ge1=setOf("GE1")
    @Test fun exactCodeScopeAndOverlap(){
        assertEquals(101,ref.entries.size)
        assertEquals(101,ref.entries.map{it.code}.distinct().size)
        assertNull(ref.select(null,ge1,"8095"))
        assertNull(ref.select(ref.EDITION,setOf("GE2"),"8095"))
        assertNull(ref.select(ref.EDITION,setOf("GE1","GE2"),"8095"))
        assertNull(ref.select(ref.EDITION,ge1,"AGS 24"))
        val ags=MiniFullRepairCatalog.mercedesAgsGe1(ref.EDITION,ge1,"8095")!!
        assertTrue(ags.checks.any{it.contains("A92b1")})
        assertTrue(ags.measurements.any{it.contains("85 бар")})
        val gs=MiniFullRepairCatalog.mercedesGsIi(MercedesGsIi7155Reference.EDITION,932,"8095")!!
        assertTrue(gs.checks.none{it.contains("A92b1")})
        assertTrue(gs.measurements.none{it.contains("85 бар")})
    }
    @Test fun separateLearningMessagesAndConditions(){
        assertEquals(2,ref.learning.size)
        assertNull(ref.learn(ref.EDITION,ge1,"GS 24"))
        assertNull(ref.learn(ref.EDITION,setOf("GE2"),"AGS 24"))
        assertNull(MiniFullRepairCatalog.mercedesAgsGe1(ref.EDITION,ge1,"AGS 24"))
        val card=MiniFullRepairCatalog.mercedesAgsGe1Learning(ref.EDITION,ge1,"AGS 24")!!
        assertTrue(card.measurements.any{it.contains("24 В")})
        assertTrue(card.measurements.any{it.contains("60 бар")})
        assertTrue(card.checks.any{it.contains("стояночный тормоз")||it.contains("включение тормоза")})
    }
    @Test fun allCardsSourceAndSafety(){
        assertEquals(22,ref.components.size)
        assertEquals(22,ref.components.map{it.id}.distinct().size)
        assertEquals(7,ref.limits.size)
        for(e in ref.entries){
            val c=MiniFullRepairCatalog.mercedesAgsGe1(ref.EDITION,ge1,e.code)!!
            assertTrue(c.checks.any{it.contains("сброса давления")})
            assertTrue(c.materials.any{it.url.endsWith("#page=110")})
            assertTrue(c.materials.any{it.url.contains("jimdofree")})
        }
    }
}
