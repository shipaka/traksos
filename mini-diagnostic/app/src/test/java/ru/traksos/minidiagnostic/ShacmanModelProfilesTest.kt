package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class ShacmanModelProfilesTest {
    @Test fun exactModelCandidatesOnly(){
        assertEquals(15,ShacmanModelProfiles.entries.size)
        assertEquals(35,ShacmanModelProfiles.entries.sumOf{it.facts.size})
        assertNull(ShacmanModelProfiles.find("Volvo","X6000"))
        assertNull(ShacmanModelProfiles.find("Shacman","X6000E"))
        val ev=ShacmanModelProfiles.find("Shacman","H6000e")!!
        assertTrue(ev.facts.none{it.system==TruckSystem.ENGINE})
        assertTrue(ev.facts.any{it.value.contains("600/800 В")})
        assertTrue(ShacmanModelProfiles.SCOPE.contains("не подтверждение"))
        assertTrue(MiniModelWorkshopIndex.modelLinked("Shacman","H6000e").isEmpty())
    }
    @Test fun exportPreservesReferenceKind(){
        val rows=MiniManualFactsSnapshot.rows().filter{it.group.startsWith("oem-")}
        assertEquals(35,rows.size)
        assertTrue(rows.all{it.kind=="reference"&&it.model!=null&&it.scope==ShacmanModelProfiles.SCOPE})
        assertTrue(rows.all{it.source.startsWith("https://")})
    }
}
