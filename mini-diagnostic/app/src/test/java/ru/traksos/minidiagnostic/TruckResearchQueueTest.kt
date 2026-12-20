package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckResearchQueueTest {
    private val k=TruckEcuProfileKey(TruckConfiguration("КамАЗ","К5",null,"",TruckSystem.UNKNOWN),"","","","","","",TruckProtocolFamily.UNKNOWN)
    @Test fun incompleteProfileCanBeRecordedWithoutClaimingCompatibility() {
        val rows=TruckResearchQueue.add(emptyList(),k,TruckResearchReason.NO_PROFILE,1)
        assertEquals(1,rows.size)
        assertEquals(TruckProfileStatus.INCOMPLETE,TruckEcuProfiles().status(rows.single().key))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun duplicateCountsButDifferentRevisionAndReasonRemainSeparate() {
        val first=TruckResearchQueue.add(emptyList(),k,TruckResearchReason.NO_PROFILE,1)
        val second=TruckResearchQueue.add(first,k,TruckResearchReason.NO_PROFILE,2)
        assertEquals(2,second.single().occurrences)
        assertEquals(2L,second.single().lastSeenMs)
        val third=TruckResearchQueue.add(second,k.copy(ecuSoftware="v2"),TruckResearchReason.NO_PROFILE,3)
        assertEquals(3,TruckResearchQueue.add(third,k,TruckResearchReason.UNKNOWN_CODE,4).size)
    }
    @Test fun boundedNewestFirstAndDuplicateStillUpdatesAtCapacity() {
        var rows=emptyList<TruckResearchEntry>()
        repeat(TruckResearchQueue.LIMIT+5){i->
            rows=TruckResearchQueue.add(rows,k.copy(ecuPart=i.toString()),TruckResearchReason.NO_PROFILE,i.toLong())
        }
        assertEquals(TruckResearchQueue.LIMIT,rows.size)
        assertEquals((TruckResearchQueue.LIMIT+4).toString(),rows.first().key.ecuPart)
        assertEquals("5",rows.last().key.ecuPart)

        val retained=rows.last()
        rows=TruckResearchQueue.add(rows,retained.key,retained.reason,1_000)
        assertEquals(TruckResearchQueue.LIMIT,rows.size)
        assertEquals(retained.key,rows.first().key)
        assertEquals(2,rows.first().occurrences)
        assertEquals(1_000L,rows.first().lastSeenMs)
    }
    @Test(expected=IllegalArgumentException::class)
    fun rejectControlCharacters(){TruckResearchQueue.add(emptyList(),k.copy(ecuPart="a\nb"),TruckResearchReason.NO_PROFILE,0)}
}
