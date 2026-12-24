package ru.traksos.minidiagnostic

import org.junit.Test
import org.junit.Assert.*

class J1939UnifiedRecordTest {
    private fun bytes(vararg n: Int) = n.map { it.toByte() }.toByteArray()
    private fun cdp(vararg n: Int): CdpJ1939EcuReply {
        val hex = (listOf(3) + n.toList()).joinToString(" ") { it.toString(16).padStart(2,'0') }
        return (CdpJ1939Envelope.parseLogical(hex) as CdpJ1939Reply.Data).ecus.single()
    }
    @Test fun explicitZeroFromIndependentDm1Example() {
        val b = intArrayOf(0,255,0,0,0,0,255,255)
        val raw = TruckJ1939.decode(65226,3,bytes(*b))!!
        assertTrue(raw.explicitNoCodes)
        assertTrue(j1939CompleteSourceList(cdp(*b)))
        assertTrue(cdp(*b).codes.isEmpty())
    }
    @Test fun onLampWithZeroIsNotCleanActiveMemory() {
        for (shift in 0..6 step 2) {
            val b = intArrayOf(1 shl shift,255,0,0,0,0,255,255)
            assertNull(TruckJ1939.decode(65226,3,bytes(*b)))
            assertFalse(j1939CompleteSourceList(cdp(*b)))
            assertTrue(TruckJ1939.decode(65227,3,bytes(*b))!!.explicitNoCodes)
            assertTrue(j1939CompleteSourceList(cdp(*b), CdpEmissionRead.DM2))
        }
    }
    @Test fun allModernFieldCombinationsAgreeAcrossPaths() {
        for (upper in 0..7) for (fmi in 0..31) for (oc in listOf(0,1,126,127)) {
            val b = intArrayOf(0,255,0x6E,0xAB,(upper shl 5) or fmi,oc)
            val a = TruckJ1939.decode(65226,3,bytes(*b))!!.codes.single()
            val c = cdp(*b).codes.single()
            assertEquals(0xAB6E or (upper shl 16),a.spn)
            assertEquals(fmi,a.fmi)
            assertEquals(if(oc==127) null else oc,a.occurrence)
            assertEquals(a.spn,c.spn)
            assertEquals(a.fmi,c.fmi)
            assertEquals(a.occurrence,c.occurrences)
        }
    }
    @Test fun reservedSpnNeverBecomesOrdinaryCodeOrEmptyList() {
        val b = intArrayOf(0,255,255,255,0xE3,1)
        assertNull(TruckJ1939.decode(65226,3,bytes(*b)))
        val c = cdp(*b)
        assertEquals(1,c.unresolvedRecords)
        assertTrue(c.codes.isEmpty())
        assertFalse(j1939CompleteSourceList(c))
    }
    @Test fun legacyRemainsUnresolvedForModernSpnDecoding() {
        val b = intArrayOf(0,255,110,0,3,129)
        val a = TruckJ1939.decode(65226,3,bytes(*b))!!.codes.single()
        assertTrue(a.legacyConversion)
        assertNull(a.spn)
        assertEquals(1,a.occurrence)
        val c = cdp(*b)
        assertEquals(1,c.unresolvedRecords)
        assertFalse(j1939CompleteSourceList(c))
    }
    @Test fun validRecordWithPlaceholderKeepsPartialEvidenceOnly() {
        for (fill in listOf(0,255)) {
            val b = intArrayOf(0,255,110,0,3,2,fill,fill,fill,fill)
            assertNull(TruckJ1939.decode(65226,3,bytes(*b)))
            val c = cdp(*b)
            assertEquals(110,c.codes.single().spn)
            assertFalse(j1939CompleteSourceList(c))
        }
    }
    @Test fun multipleValidRecordsRemainOrderedAndComplete() {
        val b = intArrayOf(0,255,110,0,3,2,251,6,11,50)
        val a = TruckJ1939.decode(65227,3,bytes(*b))!!
        val c = cdp(*b)
        assertEquals(listOf(110,1787),a.codes.map { it.spn })
        assertEquals(a.codes.map { it.spn },c.codes.map { it.spn })
        assertTrue(j1939CompleteSourceList(c))
    }
}
