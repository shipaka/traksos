package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class BendixAdvancedTrailerReferenceTest {
    @Test fun exactFormatsAndAmbiguity() {
        val s=DisplayReferenceEdition.BENDIX_ADV_SINGLE
        val m=DisplayReferenceEdition.BENDIX_ADV_MC2
        val c=DisplayReferenceLookup
        assertEquals(39,BendixAdvancedTrailerReference.singleCount)
        assertEquals(52,BendixAdvancedTrailerReference.multiCount)
        assertTrue(c.find(s,"SPN 1809/14")!!.condition!!.contains("8/5"))
        assertTrue(c.find(s,"SID 69/13")!!.condition!!.contains("13/4"))
        assertTrue(c.find(m,"BLINK 6/3")!!.condition!!.contains("питающего кабеля"))
        assertNotNull(c.find(m,"0x002A00"))
        assertNull(c.find(s,"0x002A00"))
        assertNull(c.find(m,"SPN 789/0"))
        assertNull(c.find(s,"BLINK 1/1"))
        assertNull(c.find(s,"789/0"))
        assertNull(c.find(s,"BLINK 4/1"))
        assertNotNull(c.find(m,"BLINK 4/1"))
        assertEquals(listOf(s),ReferenceSelection.forTarget("bendix-adv-single"))
        assertEquals(listOf(m),ReferenceSelection.forTarget("bendix-adv-mc2"))
    }
    @Test fun remainingMcTablePreservesMissingAndAmbiguousAliases() {
        val m=DisplayReferenceEdition.BENDIX_ADV_MC2
        val s=DisplayReferenceEdition.BENDIX_ADV_SINGLE
        val c=DisplayReferenceLookup
        assertTrue(c.find(m,"SID 99/14")!!.condition!!.contains("8/5"))
        assertTrue(c.find(m,"0x014E00")!!.condition!!.contains("Смещение"))
        assertNull(c.find(m,"SID 99/2")) // not the single-channel definition
        assertTrue(c.find(m,"0x004800")!!.condition!!.contains("Избыточное"))
        assertTrue(c.find(m,"BLINK 12/4")!!.condition!!.contains("Недостаточное"))
        assertFalse(c.find(m,"BLINK 12/4")!!.condition!!.contains("Избыточное"))
        assertTrue(c.find(m,"SID 254/11")!!.condition!!.contains("Избыточное"))
        assertNull(c.find(m,"BLINK 8/2"))
        assertNull(c.find(m,"0x000000"))
        assertNull(c.find(s,"0x004800"))
        assertTrue(c.find(m,"0x012500")!!.condition!!.contains("движению"))
    }
    @Test fun exportPreservesNamespacesAndScope() {
        val rows=BendixAdvancedTrailerReference.exportRows()
        assertEquals(267,rows.size)
        assertEquals(rows.size,rows.distinctBy{Triple(it.family,it.format,it.code)}.size)
        assertTrue(rows.all{it.scope.isNotBlank()&&it.source.startsWith("https://")})
        assertTrue(rows.any{it.format=="internal_hex"&&it.code=="0X002A00"})
        assertTrue(rows.any{it.format=="sid_fmi"&&it.code=="SID 1/0"})
    }
}
