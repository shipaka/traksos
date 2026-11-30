package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class TruckJ1587Test {
    private fun frame(vararg values: Int): ByteArray =
        (values.toList()+((-values.sum()) and 255)).map { it.toByte() }.toByteArray()
    @Test fun activeAndInactiveCodesWithOptionalCounts() {
        val result=TruckJ1587.decode(frame(128,194,5,100,0xA3,7,5,0x74)) as LegacyTruckCapture.Table
        assertEquals(128,result.mid)
        assertEquals(2,result.codes.size)
        val a=result.codes[0]
        assertEquals(LegacyIdKind.PID,a.kind)
        assertEquals(100,a.identifier)
        assertEquals(3,a.fmi)
        assertEquals(7,a.occurrence)
        assertTrue(a.active)
        val b=result.codes[1]
        assertEquals(LegacyIdKind.SID,b.kind)
        assertEquals(4,b.fmi)
        assertFalse(b.active)
        assertNull(b.occurrence)
    }
    @Test fun expandedCodeAndZeroOccurrencePreserved() {
        val t=TruckJ1587.decode(frame(130,194,3,200,0x91,0)) as LegacyTruckCapture.Table
        assertEquals(LegacyIdKind.EXPANDED_UNRESOLVED,t.codes.single().kind)
        assertNull(t.codes.single().fmi)
        assertEquals(0,t.codes.single().occurrence)
        assertEquals(listOf(200,145,0),t.codes.single().raw)
    }
    @Test fun malformedFramesDoNotYieldEmptyTables() {
        assertEquals(LegacyTruckCapture.Invalid("CHECKSUM"),TruckJ1587.decode(frame(128,194,0).also { it[3]=0 }))
        assertEquals(LegacyTruckCapture.Invalid("TRUNCATED_TABLE"),TruckJ1587.decode(frame(128,194,3,1,0x20)))
        assertEquals(LegacyTruckCapture.Invalid("TRUNCATED_CODE"),TruckJ1587.decode(frame(128,194,1,1)))
        assertEquals(LegacyTruckCapture.Invalid("TRUNCATED_OCCURRENCE"),TruckJ1587.decode(frame(128,194,2,1,0xA0)))
        assertEquals(LegacyTruckCapture.Invalid("FRAME_LENGTH"),TruckJ1587.decode(ByteArray(22)))
    }
    @Test fun unsupportedFormatsAreDistinct() {
        assertEquals(LegacyTruckCapture.Unsupported("NOT_J1587"),TruckJ1587.decode(frame(127,194,0)))
        assertEquals(LegacyTruckCapture.Unsupported("NOT_STANDALONE_PID194"),TruckJ1587.decode(frame(128,100,1)))
        assertEquals(LegacyTruckCapture.Unsupported("MULTIPLE_PARAMETERS"),TruckJ1587.decode(frame(128,194,0,100,1)))
    }
    @Test fun emptyTableIsOnlyFromOneMid() {
        val r=TruckJ1587.decode(frame(136,194,0)) as LegacyTruckCapture.Table
        assertEquals(136,r.mid)
        assertTrue(r.codes.isEmpty())
    }
}
