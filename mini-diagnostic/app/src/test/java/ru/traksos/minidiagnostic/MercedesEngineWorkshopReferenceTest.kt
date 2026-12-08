package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesEngineWorkshopReferenceTest {
    private val r=MercedesEngineWorkshopReference
    private fun cards(engine:String,end:Int?=null,gen2:Boolean?=null)=
        r.cards(MercedesEngineWorkshopReference.Selection(963,engine,end,gen2))
    @Test fun exactScopeAndOilPressure(){
        assertTrue(r.cards(MercedesEngineWorkshopReference.Selection(930,"471.9")).isEmpty())
        assertTrue(cards("457.9").isEmpty())
        assertTrue(cards("470.9").any{it.aliases=="oil-1800-470"&&it.details.any{s->s.contains("2,8")}})
        assertFalse(cards("470.9").any{it.aliases=="oil-1800-471"})
        assertTrue(cards("473.9").any{it.aliases=="oil-1800-471"&&it.details.any{s->s.contains("3,3")}})
        assertFalse(cards("936.9").any{it.aliases.startsWith("oil-")||it.aliases=="compression"})
    }
    @Test fun injectionVersionsAreSeparated(){
        assertTrue(cards("471.9",32690).any{it.aliases=="fuel-limit-early"})
        assertFalse(cards("471.9",32691).any{it.aliases=="fuel-limit-early"})
        assertFalse(cards("471.9").any{it.aliases=="fuel-limit-early"||it.aliases=="fuel-prime-late"})
        assertTrue(cards("471.9",32691,true).any{it.aliases=="fuel-limit-gen2"})
        assertFalse(cards("471.9",32691,true).any{it.aliases=="fuel-limit-base"})
        assertFalse(cards("470.9").any{it.aliases=="fuel-limit-base"||it.aliases=="fuel-limit-gen2"})
    }
    @Test fun numericSourceRecordsAreNotUniversal(){
        assertEquals(24,r.entries.size)
        assertEquals(24,r.entries.map{it.id}.distinct().size)
        assertTrue(cards("471.9").single{it.aliases=="fuel-leak"}.details.any{it.contains("не применять это значение к рабочему давлению")})
        assertTrue(cards("936.9").any{it.aliases=="fuel-35040e"})
        assertTrue(cards("936.9").any{it.aliases=="coolant-leak"})
    }
    @Test fun exportedRepairMaterialLimit(){
        // Full export regression: server schema material cap is 16. The UI resolver
        // still retains complete material lists and the independent source browser.
        val rows=TechBaseReferenceSnapshot.rows()
        assertTrue(rows.isNotEmpty())
        assertTrue(rows.mapNotNull{MiniRepairSnapshotBridge.forRow(it)}.all{it.materials.size<=16})
    }
}
