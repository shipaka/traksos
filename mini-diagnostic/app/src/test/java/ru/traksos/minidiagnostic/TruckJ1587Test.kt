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
    private fun sections(data:List<Int>,mid:Int=128):List<ByteArray> {
        val chunks=listOf(data.take(14))+data.drop(14).chunked(15)
        val last=chunks.size-1
        return chunks.mapIndexed { i,chunk ->
            val header=if(i==0) listOf(mid,192,3+chunk.size,194,last shl 4,data.size)
                else listOf(mid,192,2+chunk.size,194,(last shl 4) or i)
            frame(*(header+chunk).toIntArray())
        }
    }
    @Test fun allSupportedTableLengthsReassembleExactly() {
        for(n in 18..239) {
            val data=if(n%2==0) List(n/2){listOf(it,0x20)}.flatten()
                else listOf(200,0xA3,7)+List((n-3)/2){listOf(it,0x20)}.flatten()
            val frames=sections(data)
            val table=TruckJ1587.decodeSections(frames) as LegacyTruckCapture.Table
            assertEquals("length $n",data,table.codes.flatMap { it.raw })
            assertEquals(128,table.mid)
            assertTrue(frames.all { it.size<=21 })
        }
    }
    @Test fun rejectsMissingReorderedDuplicatedAndMixedSections() {
        val data=List(16){listOf(it,0x20)}.flatten()
        val f=sections(data)
        assertTrue(TruckJ1587.decodeSections(f.dropLast(1)) is LegacyTruckCapture.Invalid)
        assertTrue(TruckJ1587.decodeSections(f.reversed()) is LegacyTruckCapture.Invalid)
        assertTrue(TruckJ1587.decodeSections(listOf(f[0],f[1],f[1])) is LegacyTruckCapture.Invalid)
        assertTrue(TruckJ1587.decodeSections(listOf(f[0],sections(data,129)[1],f[2])) is LegacyTruckCapture.Invalid)
        assertTrue(TruckJ1587.decodeSections(listOf(f[0],f[1],f[2].copyOf().also { it[1]=0 })) is LegacyTruckCapture.Invalid)
    }
    @Test fun rejectsFalseByteCountTotalAndTruncatedCode() {
        val data=List(9){listOf(it,0x20)}.flatten()
        val f=sections(data)
        val badCount=frame(128,192,16,194,16,18,*data.take(14).toIntArray())
        val badTotal=frame(128,192,17,194,16,19,*data.take(14).toIntArray())
        assertEquals(LegacyTruckCapture.Invalid("SECTION_BYTE_COUNT"),TruckJ1587.decodeSections(listOf(badCount,f[1])))
        assertEquals(LegacyTruckCapture.Invalid("SECTION_INCOMPLETE"),TruckJ1587.decodeSections(listOf(badTotal,f[1])))
        assertEquals(LegacyTruckCapture.Invalid("TRUNCATED_OCCURRENCE"),
            TruckJ1587.decodeSections(sections(data.dropLast(1)+0xA0)))
    }
}
