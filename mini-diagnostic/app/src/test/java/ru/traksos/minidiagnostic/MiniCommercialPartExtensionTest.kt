package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniCommercialPartExtensionTest {
    @Test fun exactDensoNumbersPreserveHyphen() {
        assertEquals("N04C-TW",MiniPartCatalog.lookup(VehicleKind.TRUCK,"89661-37600").single().family)
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"8966137600").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"175800-897#").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,"89661-37600").isEmpty())
    }
    @Test fun mercedesAliasesAreNotNewHardware() {
        assertEquals("A2C90478005",MiniPartApplications.byPrintedLabel(VehicleKind.TRUCK,"A0034469302").single().part)
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"A0034469302").isEmpty())
        assertTrue(MiniPartApplications.byPrintedLabel(VehicleKind.TRUCK,"A003446930").isEmpty())
    }
    @Test fun distinctEvidenceLevels() {
        assertEquals(PartEvidence.OEM,MiniPartCatalog.lookup(VehicleKind.TRUCK,"5317106").single().evidence)
        assertEquals(PartEvidence.SECONDARY,MiniPartCatalog.lookup(VehicleKind.TRUCK,"4943134").single().evidence)
        assertEquals(PartEvidence.SECONDARY,MiniPartCatalog.lookup(VehicleKind.TRAILER,"35505020090").single().evidence)
    }
    @Test fun brakeAndEngineScopes() {
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,"4461300140").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"35505020090").isEmpty())
        assertEquals("EBS EPB MB Truck",MiniPartCatalog.lookup(VehicleKind.TRUCK,"4461300140").single().family)
    }
}
