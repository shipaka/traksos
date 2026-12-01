package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class SorlDiagnosticEvidenceTest {
    @Test fun protocolScopeNotInheritedByOtherSystems(){
        assertTrue(SorlDiagnosticEvidence.notes("sorl-trailer-abs").any{it.contains("ISO 14230")})
        assertTrue(SorlDiagnosticEvidence.notes("sorl-research").isEmpty())
        assertTrue(SorlDiagnosticEvidence.notes("vie-tebs").isEmpty())
        assertTrue(SorlDiagnosticEvidence.notes(null).isEmpty())
    }
    @Test fun truckAndTrailerEvidenceSeparate(){
        val truck=MiniPartCatalog.lookup(VehicleKind.TRUCK,"CM4XL-13VI EDB").single()
        assertTrue(SorlDiagnosticEvidence.truckNotes(truck).any{it.contains("K-line")})
        val ebs=MiniPartCatalog.lookup(VehicleKind.TRUCK,"36362010020").single()
        assertTrue(SorlDiagnosticEvidence.truckNotes(ebs).any{it.contains("40002206081")})
        val trailer=MiniPartCatalog.lookup(VehicleKind.TRAILER,"35503100090").single()
        assertTrue(SorlDiagnosticEvidence.truckNotes(trailer).isEmpty())
    }
}
