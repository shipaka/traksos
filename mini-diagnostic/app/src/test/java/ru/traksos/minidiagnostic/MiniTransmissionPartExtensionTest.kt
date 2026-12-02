package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniTransmissionPartExtensionTest {
    @Test fun allisonGenerationBoundaries() {
        val gen5=MiniPartCatalog.lookup(VehicleKind.TRUCK,"29556884").single()
        val gen6=MiniPartCatalog.lookup(VehicleKind.TRUCK,"29562548").single()
        assertEquals("Gen5 A63",gen5.family)
        assertEquals("Gen6 C73M",gen6.family)
        assertTrue(gen5.variant.contains("несовместимы"))
        assertEquals(PartEvidence.OEM,gen6.evidence)
    }
    @Test fun zfSecondaryAndExactScope() {
        assertEquals(PartEvidence.SECONDARY,MiniPartCatalog.lookup(VehicleKind.TRUCK,"6070 023 002").single().evidence)
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,"6070023002").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"6070023").isEmpty())
    }
    @Test fun eatonCodesRequireFamilyAndFmi() {
        val c=TruckBulletinCatalog
        assertNotNull(c.lookup(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 63 FMI 5"))
        assertNull(c.lookup(BulletinFamily.EATON_ULTRASHIFT_PLUS,"FC 63"))
        assertNull(c.lookup(BulletinFamily.EATON_ULTRASHIFT_PLUS,"SPN 63 FMI 5"))
        assertNull(c.lookup(BulletinFamily.EATON_FULLER_ADVANTAGE,"FC 63 FMI 5"))
        assertNotNull(c.lookup(BulletinFamily.EATON_FULLER_ADVANTAGE,"FC 12 FMI 13"))
    }
    @Test fun referencesNeverAuthorizeAccess() {
        assertEquals(12,MiniTransmissionPartExtension.entries.size)
        MiniAdapterKind.entries.forEach{assertFalse(MiniAdapterPolicy.liveReadAllowed(it));assertFalse(MiniAdapterPolicy.clearAllowed(it))}
    }
}
