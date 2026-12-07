package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesGmFuseReferenceTest {
    private val ref = MercedesGmFuseReference
    @Test fun allPositionsAreUniqueAndBlockScoped() {
        assertEquals(60,ref.fuses.size)
        assertEquals(60,ref.fuses.map { it.id }.distinct().size)
        assertEquals((1..32).toList(),ref.fuses.filter { it.block=="A7" }.map { it.number })
        for (block in listOf("A1","A2")) {
            val rows=ref.fuses.filter { it.block==block }
            assertEquals((1..14).toList(),rows.map { it.number })
            assertTrue(rows.all { it.handbookTextA==null && it.secondaryTableA==null })
        }
        assertNull(ref.fuse("A7",33))
        assertNull(ref.fuse("A3",1))
        assertNotEquals(ref.fuse("A1",1)?.consumer,ref.fuse("A7",1)?.consumer)
    }
    @Test fun differingSourceRatingsAreNotCollapsed() {
        assertEquals(listOf(9,12,13,16,18,19,27,29,31),ref.fuses.filter { it.ratingConflict }.map { it.number })
        assertEquals(20,ref.fuse("A7",9)?.handbookTextA)
        assertEquals(30,ref.fuse("A7",9)?.secondaryTableA)
        assertTrue(ref.fuse("A7",9)!!.ratingNote.contains("Расхождение"))
        assertTrue(ref.fuse("A2",11)!!.ratingNote.contains("не установлен"))
        assertFalse(ref.fuse("A7",23)!!.ratingConflict)
    }
    @Test fun allTriageReferencesResolveWithoutCrossBlockFallback() {
        assertEquals(12,ref.triage.size)
        assertEquals(6,ref.relays.size)
        assertNull(ref.relay("A7",6))
        assertTrue(ref.relay("A7",7)!!.locationNote.contains("не подтверждено"))
        for (id in ref.triage.flatMap { it.refs }) {
            val parts=id.split("/")
            val number=parts[1].drop(1).toInt()
            if(parts[1].startsWith("F")) assertNotNull(ref.fuse(parts[0],number))
            else assertNotNull(ref.relay(parts[0],number))
        }
    }
}
