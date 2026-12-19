package ru.traksos.minidiagnostic
import org.junit.Test
import org.junit.Assert.assertEquals

class Mp3ParameterEvidenceTest {
    @Test fun coverage() {
        val rows=Mp3ParameterEvidence.blocks
        assertEquals(9,rows.size)
        assertEquals(30,rows.sumOf { it.groups })
        assertEquals(375,rows.sumOf { it.samples })
    }
    @Test fun localSearch(){
        assertEquals(9,Mp3ParameterEvidence.search("").size)
        assertEquals(1,Mp3ParameterEvidence.search("bs колёс").size)
        assertEquals(0,Mp3ParameterEvidence.search("Scania").size)
    }
}
