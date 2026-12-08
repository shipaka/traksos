package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class ShacmanModelProfilesTest {
    @Test fun exactModelCandidatesOnly(){
        assertEquals(17,ShacmanModelProfiles.entries.size)
        assertEquals(44,ShacmanModelProfiles.entries.sumOf{it.facts.size})
        val candidates=TruckCatalog.candidates.single{it.maker=="Shacman"}.families.toSet()
        val documented=ShacmanModelProfiles.entries.map{it.model}.toSet()
        val curated=TruckCatalog.curatedCandidates.single{it.maker=="Shacman"}.families.toSet()
        assertEquals(curated,documented)
        assertTrue(candidates.containsAll(documented))
        val supplemental=candidates-documented
        assertTrue(supplemental.isNotEmpty())
        assertTrue(supplemental.all{ShacmanModelProfiles.find("Shacman",it)==null})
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
        assertEquals(44,rows.size)
        assertTrue(rows.all{it.kind=="reference"&&it.model!=null&&it.scope==ShacmanModelProfiles.SCOPE})
        assertTrue(rows.all{it.source.startsWith("https://")})
    }
}
