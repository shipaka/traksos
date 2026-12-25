package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniCommercialEngineBulletinFactsTest {
    private val catalog = MiniCommercialEngineBulletinFacts
    private val spn = MiniCommercialEngineBulletinFacts.System.SAE_SPN_FMI
    private val pu = MiniCommercialEngineBulletinFacts.System.OEM_PU

    @Test fun allFactsUniqueAndSourced() {
        val rows = catalog.entries
        assertEquals(18,rows.size)
        assertEquals(18,rows.distinctBy { Triple(it.scope,it.system,it.key) }.size)
        assertEquals(7,rows.map { it.scope }.distinct().size)
        assertEquals(10,rows.count { it.system == spn })
        assertEquals(8,rows.count { it.system == pu })
        assertTrue(rows.all { it.source.startsWith("https://") && it.locator.isNotBlank() && it.labelRu.isNotBlank() })
    }

    @Test fun scopeAndCodeSystemCannotLeak() {
        val isuzu = MiniCommercialEngineBulletinFacts.Scope.ISUZU_4HK1_MEX_2020
        val volvo = MiniCommercialEngineBulletinFacts.Scope.VOLVO_US10_US20
        assertNull(catalog.lookup(null,pu,"P244B"))
        assertNull(catalog.lookup(volvo,pu,"P244B"))
        assertNull(catalog.lookup(isuzu,spn,"P244B"))
        assertTrue(catalog.lookup(isuzu,pu,"P244B")!!.labelRu.contains("DOC"))
        assertNull(catalog.lookup(volvo,pu,"P0298-00"))
        assertEquals("P0298-00",catalog.lookup(volvo,spn,"175/0")!!.crossCode)
    }

    @Test fun exactCumminsCrossReferencesAndUnknowns() {
        val b101 = MiniCommercialEngineBulletinFacts.Scope.ISB67_B101_NA
        val mv = MiniCommercialEngineBulletinFacts.Scope.ISB_B67_MV_DURASTAR_NA
        val x15 = MiniCommercialEngineBulletinFacts.Scope.X15_X114B_NA
        assertEquals("FC 555",catalog.lookup(b101,spn,"101/16")!!.crossCode)
        assertEquals("FC 556",catalog.lookup(b101,spn,"101/0")!!.crossCode)
        assertNull(catalog.lookup(b101,spn,"101/1"))
        assertNull(catalog.lookup(mv,spn,"101/16"))
        assertEquals("FC 1922",catalog.lookup(mv,spn,"3251/0")!!.crossCode)
        assertNull(catalog.lookup(x15,spn,"7827/31")!!.crossCode)
    }
}
