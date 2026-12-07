package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class ShacmanCumminsMReferenceTest {
    @Test fun exactApplicationWithoutFitmentInference(){
        val r=ShacmanCumminsMReference
        assertEquals(listOf("M10","M13"),r.candidates("Shacman","X5000").map{it.id})
        assertEquals(listOf("M13"),r.candidates("Shacman","H6000").map{it.id})
        assertTrue(r.candidates("Shacman","H6000e").isEmpty())
        assertTrue(r.candidates("Shacman","M3000S").isEmpty())
        assertTrue(r.candidates("Volvo","X5000").isEmpty())
        assertEquals(20,MiniManualFactsSnapshot.rows().count{it.group.startsWith("cummins-m")})
        assertTrue(MiniManualFactsSnapshot.rows().filter{it.group.startsWith("cummins-m")}.all{it.kind=="reference"})
    }
}
