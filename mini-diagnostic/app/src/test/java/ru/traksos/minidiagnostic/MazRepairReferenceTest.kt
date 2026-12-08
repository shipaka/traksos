package ru.traksos.minidiagnostic
import java.io.File
import org.junit.Assert.*
import org.junit.Test

class MazRepairReferenceTest {
    private fun asset(name: String): String = listOf(File("src/debug/assets/$name"),
        File("app/src/debug/assets/$name"), File("mini-diagnostic/app/src/debug/assets/$name")).first { it.isFile }.readText()
    @Test fun coverageAndStatusIsolation() {
        val lookup = MazCandidateLookup.parse(asset("maz-candidate-lookup.tsv"))
        val ref = MazRepairReference.parse(asset("maz-repair-reference.tsv"))
        assertEquals(418, lookup.rows.count { ref.forFault(it).isNotEmpty() })
        assertTrue(lookup.rows.filterNot { it.isFault }.all { ref.forFault(it).isEmpty() })
        assertTrue(ref.forFault(MazCandidateRow(MazCandidateTable.YAMZ530_B2, "SPN 175 FMI 4", "", true)).isEmpty())
    }
    @Test fun exactNamespacesAndModel() {
        val ref = MazRepairReference.parse(asset("maz-repair-reference.tsv"))
        val abs = ref.forFault(MazCandidateRow(MazCandidateTable.WABCO_ABS, "2-1", "", true))
        val ecas = ref.forFault(MazCandidateRow(MazCandidateTable.WABCO_ECAS, "2-1", "", true))
        assertTrue(abs.isNotEmpty())
        assertTrue(ecas.isNotEmpty())
        assertNotEquals(abs, ecas)
        assertTrue(ref.wiringForExactModel("МАЗ", "543205").isNotEmpty())
        assertTrue(ref.wiringForExactModel("МАЗ", "5432").isEmpty())
        assertTrue(ref.wiringForExactModel("КамАЗ", "543205").isEmpty())
    }
}
