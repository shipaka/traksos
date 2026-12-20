package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class MiniSelectionDialogTest {
    @Test fun caseInsensitiveAndMultipleWords(){
        assertTrue(miniSelectionMatches("Renault Trucks","  trucks renault  "))
        assertTrue(miniSelectionMatches("КамАЗ","камаз"))
        assertTrue(miniSelectionMatches("Mercedes-Benz","benz"))
        assertFalse(miniSelectionMatches("Volvo","DAF"))
    }
    @Test fun faultSearchMatchesCodeAndDescription(){
        val text="SPN 100 / FMI 3 Давление масла Напряжение выше нормы"
        assertTrue(miniSelectionMatches(text,"SPN 100"))
        assertTrue(miniSelectionMatches(text,"100 fmi 3"))
        assertTrue(miniSelectionMatches(text,"давление масла"))
        assertFalse(miniSelectionMatches(text,"SPN 200"))
        assertFalse(miniSelectionMatches(text,"температура"))
    }
    @Test fun emptySearchPreservesCatalog(){
        assertTrue(TruckCatalog.candidates.all{miniSelectionMatches(it.maker,"  ")})
        assertFalse(TruckCatalog.liveReadAllowed())
    }

    @Test fun selectedFirstWithoutDroppingOrDuplicatingRows(){
        val entries=listOf("FH3","FH4","FH5","FH4").mapIndexed{index,title->MiniSelectionEntry(index,index,title)}
        assertEquals(listOf(3,0,1,2),miniSelectionResults(entries," ",3).map{it.index})
        assertEquals(listOf(0,1,2,3),miniSelectionResults(entries,"",99).map{it.index})
    }

    @Test fun exactMatchesFirstButNeverInventsOrMergesModels(){
        val entries=listOf("FH4 460","FH4","FH5","fh4").mapIndexed{index,title->MiniSelectionEntry(index,index,title)}
        assertEquals(listOf(1,3,0),miniSelectionResults(entries," fh4 ",2).map{it.index})
        assertEquals(listOf(0),miniSelectionResults(entries,"460 FH4",null).map{it.index})
        assertTrue(miniSelectionResults(entries,"FH6",null).isEmpty())
    }
    @Test fun groupSearchKeepsOriginalTruckSelections(){
        val rows=TruckCatalog.candidates.mapIndexed{i,c->MiniSelectionEntry(i,c,c.maker)}
        fun makers(q:String)=miniSelectionResults(rows,q,null).map{it.item.maker}.toSet()
        assertEquals(setOf("SITRAK","HOWO","Sinotruk"),makers("синотрак"))
        assertEquals(setOf("HOWO"),makers("Sinotruk Хово"))
        assertEquals(setOf("IVECO"),makers("ивеко"))
        assertEquals(setOf("Hyundai"),makers("хендай"))
        assertTrue(miniSelectionResults(listOf(MiniSelectionEntry(0,"HOWO","HOWO")),"sinotruk",null).isEmpty())
    }
}
