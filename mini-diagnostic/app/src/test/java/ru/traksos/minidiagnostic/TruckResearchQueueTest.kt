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
    @Test fun boundedNewestFirst() {
        var rows=emptyList<TruckResearchEntry>()
        repeat(55){i->rows=TruckResearchQueue.add(rows,k.copy(ecuPart=i.toString()),TruckResearchReason.NO_PROFILE,i.toLong())}
        assertEquals(50,rows.size)
        assertEquals("54",rows.first().key.ecuPart)
        assertEquals("5",rows.last().key.ecuPart)
    }
    @Test(expected=IllegalArgumentException::class)
    fun rejectControlCharacters(){TruckResearchQueue.add(emptyList(),k.copy(ecuPart="a\nb"),TruckResearchReason.NO_PROFILE,0)}
}
