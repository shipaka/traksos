package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFunctionArtworkTest {
    @Test fun everyDiagnosticFunctionHasADistinctIllustration(){
        val resources=MiniDiagnosticFunction.entries.map { fn ->
            val resource=miniTileArtwork(miniFunctionLabel(fn))
            assertNotNull(fn.title, resource)
            resource
        }
        assertEquals(MiniDiagnosticFunction.entries.size,resources.toSet().size)
    }
    @Test fun artworkDoesNotGrantLiveOperations(){
        MiniDiagnosticFunction.entries.forEach { assertFalse(it.liveAllowed()) }
    }
    @Test fun newlyIllustratedSystemsDoNotShareResource(){
        val keys=listOf("ENGINE","КПП","ABS / EBS","ECAS","SCR / DPF","RETARDER","ПАНЕЛЬ","BODY")
        val resources=keys.map { miniTileArtwork(it).also { res -> assertNotNull(it,res) } }
        assertEquals(keys.size,resources.toSet().size)
    }
}
