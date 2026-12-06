package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class MercedesLegacyReferenceTest {
    @Test fun explicitScopedKeys() {
        val rows=MercedesLegacyReference.entries
        assertEquals(468,rows.size)
        assertEquals(rows.size,rows.distinctBy { it.family to it.code }.size)
        assertTrue(rows.all { it.code.matches(Regex("[0-9]{4}")) && it.description.isNotBlank() })
        assertNotNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_MR,"0308"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_FR,"0308"))
        assertNull(TruckBulletinCatalog.lookup(BulletinFamily.MB_LEGACY_MR,"308"))
    }
}
