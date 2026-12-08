package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesRetarderWskReferenceTest {
    private val ref=MercedesRetarderWskReference
    @Test fun exactCodeAndHardwareScopes(){
        assertEquals(31,ref.voithEntries.size)
        assertEquals(39,ref.wskEntries.size)
        assertEquals(31,ref.voithEntries.map{it.code}.distinct().size)
        assertEquals(39,ref.wskEntries.map{it.code}.distinct().size)
        assertNotNull(ref.select(ref.VOITH_EDITION,934,"R115H","0 02 11"))
        assertNotNull(ref.select(ref.VOITH_EDITION,934,"R115H","1 02 11"))
        assertNull(ref.select(ref.VOITH_EDITION,934,"R115H","0211"))
        assertNull(ref.select(ref.VOITH_EDITION,934,"R115HV","1 13 30"))
        assertNull(ref.select(ref.WSK_EDITION,963,"WSK","0607"))
        assertNull(ref.select(null,934,"WSK","0607"))
        assertNotNull(ref.select(ref.WSK_EDITION,934,"WSK","0607"))
    }
    @Test fun separateConnectorVariants(){
        assertEquals(62,ref.terminals.size)
        assertEquals(62,ref.terminals.map{it.socket to it.pin}.distinct().size)
        val a=ref.contacts(ref.VOITH_EDITION,"R115H","A")
        val b=ref.contacts(ref.VOITH_EDITION,"R115H","B")
        assertEquals(56,a.size)
        assertEquals(56,b.size)
        assertTrue(a.any{it.socket=="Oil A"})
        assertFalse(b.any{it.socket=="Oil A"})
        assertFalse(a.any{it.socket=="Central B"})
        assertTrue(ref.contacts(ref.VOITH_EDITION,"R115H",null).isEmpty())
        assertTrue(ref.contacts(ref.WSK_EDITION,"WSK","A").isEmpty())
    }
    @Test fun noCrossApplicationOfNumericLimits(){
        val v=MiniFullRepairCatalog.mercedesRetarderWsk(ref.VOITH_EDITION,934,"R115H","1 13 31")!!
        assertTrue(v.measurements.any{it.contains("18 Ом")})
        assertTrue(v.measurements.any{it.contains("25 Ом")})
        val w=MiniFullRepairCatalog.mercedesRetarderWsk(ref.WSK_EDITION,934,"WSK","0607")!!
        assertTrue(w.measurements.isEmpty())
        assertTrue(w.checks.none{it.contains("X2/2")})
        val t=MiniFullRepairCatalog.mercedesRetarderThermal(ref.VOITH_EDITION,"R115H")!!
        assertTrue(t.checks.any{it.contains("не нагревать")})
        assertTrue(t.measurements.any{it.contains("225 °C")})
        assertNull(MiniFullRepairCatalog.mercedesRetarderThermal(ref.WSK_EDITION,"WSK"))
        assertEquals(12,ref.displayParameters(ref.VOITH_EDITION,"R115H").size)
        assertEquals(13,ref.limits.size)
        assertTrue(ref.displayParameters(null,"R115H").isEmpty())
    }
}
