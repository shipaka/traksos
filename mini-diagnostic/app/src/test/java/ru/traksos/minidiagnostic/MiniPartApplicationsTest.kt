package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniPartApplicationsTest {
    @Test fun allReferencesResolveToHardware() {
        assertTrue(MiniPartApplications.entries.all{MiniPartCatalog.lookup(VehicleKind.TRUCK,it.part).size==1})
        assertEquals(18,MiniBoschPartExtension.entries.size)
    }
    @Test fun printedLabelPreservesPunctuationAndScope() {
        assertEquals("0281020111",MiniPartApplications.byPrintedLabel(VehicleKind.TRUCK,"650.3763010").single().part)
        assertEquals("0281020190",MiniPartApplications.byPrintedLabel(VehicleKind.TRUCK,"3601115-l50-0000").single().part)
        assertTrue(MiniPartApplications.byPrintedLabel(VehicleKind.TRAILER,"650.3763010").isEmpty())
        assertTrue(MiniPartApplications.byPrintedLabel(VehicleKind.TRUCK,"6503763010").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"650.3763010").isEmpty())
    }
    @Test fun conflictingApplicationClaimsRemainSeparate() {
        val rows=MiniPartApplications.forPart("0281020248")
        assertEquals(2,rows.size)
        assertTrue(rows.all{it.limitation.contains("Euro")})
        assertEquals("EDC17CV44",MiniPartCatalog.lookup(VehicleKind.TRUCK,"0281020248").single().family)
    }
    @Test fun noInferredApplicationForUnlistedPart() {
        assertTrue(MiniPartApplications.forPart("0281020316").isEmpty())
        assertTrue(MiniPartApplications.byPrintedLabel(VehicleKind.TRUCK,"3601115").isEmpty())
    }
}
