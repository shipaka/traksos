package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckJ1939Test {
    private fun bytes(vararg v:Int)=v.map { it.toByte() }.toByteArray()
    @Test fun singleAndMultipleFaults() {
        val one=TruckJ1939.decode(65226,3,bytes(0,255,157,0,3,1,255,255))!!
        assertEquals(TruckDmKind.ACTIVE,one.kind)
        assertEquals(157,one.codes.single().spn)
        assertEquals(3,one.codes.single().fmi)
        assertEquals(1,one.codes.single().occurrence)
        val two=TruckJ1939.decode(65227,3,bytes(0,255,157,0,3,1,251,6,11,50))!!
        assertEquals(TruckDmKind.PREVIOUS,two.kind)
        assertEquals(listOf(157,1787),two.codes.map { it.spn })
    }
    @Test fun extendedSpnAndLegacy() {
        val high=TruckJ1939.decode(65226,0,bytes(0,0,1,2,224 or 5,127))!!.codes.single()
        assertEquals(459265,high.spn)
        assertNull(high.occurrence)
        val legacy=TruckJ1939.decode(65226,0,bytes(0,0,1,2,5,128 or 1))!!.codes.single()
        assertTrue(legacy.legacyConversion)
        assertNull(legacy.spn)
    }
    @Test fun explicitEmptyIsNotMissingOrInvalid() {
        assertTrue(TruckJ1939.decode(65226,0,bytes(0,0,0,0,0,0,255,255))!!.explicitNoCodes)
        assertNull(TruckJ1939.decode(65226,0,bytes(0,0)))
        assertNull(TruckJ1939.decode(65226,0,bytes(0,0,255,255,255,255)))
        assertNull(TruckJ1939.decode(65226,0,bytes(0,0,1,2,3,4,0,0)))
        assertNull(TruckJ1939.decode(65226,255,bytes(0,0,0,0,0,0)))
        assertNull(TruckJ1939.decode(1,0,bytes(0,0,0,0,0,0)))
    }
}
