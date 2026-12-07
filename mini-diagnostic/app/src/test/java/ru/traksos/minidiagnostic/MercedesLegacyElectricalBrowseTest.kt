package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesLegacyElectricalBrowseTest{
    private val r=MercedesLegacyElectricalBrowse
    @Test fun allSectionsRequireManualConfirmation(){
        MercedesLegacyElectricalSection.entries.forEach{assertTrue(r.cards(it,false).isEmpty())}
        assertTrue(MercedesLegacyElectricalSection.options("MAN",TruckSystem.UNKNOWN).isEmpty())
    }
    @Test fun d21VoltageAndSensorScope(){
        assertEquals(71,r.cards(MercedesLegacyElectricalSection.MR,true).size)
        val a=r.cards(MercedesLegacyElectricalSection.MR_MEASURE,true,"24","0001538220")
        assertEquals(10,a.size)
        assertTrue(a.any{it.aliases=="supply24"})
        assertFalse(a.any{it.aliases=="supply12"})
        assertTrue(a.any{it.aliases=="timing"})
        assertFalse(r.cards(MercedesLegacyElectricalSection.MR_MEASURE,true,"12","unknown").any{it.aliases=="timing"})
    }
    @Test fun disputedPositionsAndVariants(){
        val fr=r.cards(MercedesLegacyElectricalSection.FR,true)
        assertEquals(76,fr.size)
        assertTrue(fr.single{it.title.startsWith("X3.15/13 ·")}.title.contains("Спорное"))
        val bts=r.cards(MercedesLegacyElectricalSection.BTS,true)
        assertEquals(49,bts.size)
        assertTrue(bts.single{it.title.startsWith("S109/3 ·")}.title.contains("Расхождение"))
        assertEquals(24,r.cards(MercedesLegacyElectricalSection.BM958,true).size)
        assertEquals(8,r.cards(MercedesLegacyElectricalSection.AXOR,true).size)
    }
    @Test fun frameModulesAndStarterStaySeparate(){
        val fm=r.cards(MercedesLegacyElectricalSection.FM,true)
        val hm=r.cards(MercedesLegacyElectricalSection.HM,true)
        assertEquals(236,fm.size+hm.size)
        assertTrue(fm.all{it.group.startsWith("A64")})
        assertTrue(hm.all{it.group.startsWith("A65")})
        assertEquals(62,r.cards(MercedesLegacyElectricalSection.START,true).size)
    }
}
