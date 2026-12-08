package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesPldWiringBrowseTest {
    @Test fun ategoDateBoundariesAndMissingScope() {
        val mr=MercedesAtegoMrFrWiringReference.System.MR
        assertTrue(MercedesPldWiringBrowse.atego("970","904","",mr).isEmpty())
        assertTrue(MercedesPldWiringBrowse.atego("974","904","2002-01-01",mr).isEmpty())
        assertTrue(MercedesPldWiringBrowse.atego("930","541","2002-01-01",mr).isEmpty())
        val old=MercedesPldWiringBrowse.atego("970","904","1999-02-28",mr)
        val next=MercedesPldWiringBrowse.atego("970","904","1999-03-01",mr)
        assertEquals("B65 · 39M",old.single{it.title.startsWith("B65 ·")}.title)
        assertEquals("B65 · 40M",next.single{it.title.startsWith("B65 ·")}.title)
        assertNotEquals(old.first().source,next.first().source)
    }

    @Test fun frSheetsRemainSeparate() {
        val rows=MercedesPldWiringBrowse.atego("970","904","2002-06-01",MercedesAtegoMrFrWiringReference.System.FR)
        assertEquals(2,rows.map{it.group}.distinct().size)
        assertTrue(rows.all{it.details.any{s->s.contains("не номер контакта")}})
    }

    @Test fun heavyEuro3AndBlueTecDoNotMix() {
        val actros=MercedesPldWiringBrowse.heavy("930","541","","MS3")
        val axor=MercedesPldWiringBrowse.heavy("944","457","944.890","MS3")
        assertEquals(42,actros.size)
        assertEquals(35,axor.size)
        assertTrue(actros.any{it.title.startsWith("F21-A7")})
        assertTrue(axor.any{it.title.startsWith("F30-A7")})
        assertTrue(MercedesPldWiringBrowse.heavy("944","457","","MS3").isEmpty())
        assertTrue(MercedesPldWiringBrowse.heavy("933","542","","MS4").isEmpty())
        val blue=MercedesPldWiringBrowse.heavy("930","541","","MS5")
        assertEquals(4,blue.size)
        assertTrue(blue.all{it.title.startsWith("Схема WIS")})
        assertTrue((actros+axor+blue).none{it.title.contains("Давление после фильтра")})
    }

    @Test fun manufacturerAndSystemAreScoped(){
        assertFalse(MercedesPldWiringBrowse.available("MAN",TruckSystem.ENGINE))
        assertFalse(MercedesPldWiringBrowse.available("Mercedes-Benz",TruckSystem.BRAKES))
        assertTrue(MercedesPldWiringBrowse.available("Mercedes-Benz",TruckSystem.ENGINE))
    }
}
