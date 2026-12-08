package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ShacmanStage22Test {
    @Test fun physicalContactsRequireExplicitDiagramConfirmation(){
        val m=ShacmanWp12Manual
        assertTrue(m.circuitsFor("WP12.375E40",false).isEmpty())
        assertTrue(m.circuitsFor(null,true).isEmpty())
        assertTrue(m.circuitsFor("WP12.375E50",true).isEmpty())
        assertEquals(14,m.circuitsFor("WP12.375E40",true).size)
    }
    @Test fun finalTwoModelProfilesAreScoped(){
        val f=ShacmanModelProfiles.find("Shacman","F2000")!!
        val x=ShacmanModelProfiles.find("Shacman","X3S")!!
        assertEquals(4,f.facts.size)
        assertEquals(5,x.facts.size)
        assertTrue(f.source.contains("weichai.com"))
        assertTrue(x.facts.any{it.value.contains("12JSDX220T-B")})
        assertTrue(MiniModelWorkshopIndex.modelLinked("Shacman","X3S").isEmpty())
        assertTrue(MiniManualFactsSnapshot.rows().filter{it.group.startsWith("oem-f2000-")||it.group.startsWith("oem-x3s-")}.all{it.kind=="reference"})
    }
}
