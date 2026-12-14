package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReferenceMenuGroupsTest {
    @Test fun lookupRoutesAndAuxiliaryCatalogsRemainSeparate(){
        val (primary,extra)=miniReferencePageGroups(MiniReferencePage.REFERENCES)
        assertEquals(listOf(MiniReferencePage.ENCYCLOPEDIA_VEHICLES,MiniReferencePage.ENCYCLOPEDIA_ECUS),primary)
        assertEquals(setOf(MiniReferencePage.GUIDE,MiniReferencePage.MODULES,MiniReferencePage.TRUCK_PARTS,MiniReferencePage.TRAILER_PARTS),extra.toSet())
        assertEquals(6,(primary+extra).distinct().size)
    }
    @Test fun faultRoutesDoNotOpenCatalogOrChangeDiagnosticState(){
        val (primary,extra)=miniReferencePageGroups(MiniReferencePage.FAULTS)
        assertEquals(listOf(MiniReferencePage.TRUCK_CODES,MiniReferencePage.TRAILER_CODES),primary)
        assertTrue(extra.isEmpty())
        assertTrue(miniReferencePageGroups(MiniReferencePage.TRUCK_CODES).first.isEmpty())
    }
}
