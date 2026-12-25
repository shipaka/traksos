package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckCanboatSpnReferenceTest {
    @Test fun licensedNewRowsAreDistinctAndSourced() {
        val added=TruckCanboatSpnReference.entries
        assertEquals(106,added.size)
        assertEquals(106,added.map { it.spn }.distinct().size)
        assertEquals(65,added.count { it.unit!=null })
        assertTrue(added.all { it.source.contains("f014e1fbb039a84b43e1830dd3921abd2a89d436") })
        assertTrue(added.all { !TruckStandardReference.hasBaseSpn(it.spn) })
        assertTrue(added.all { TruckSpnExtension.find(it.spn)==it })
        assertTrue(TruckSpnExtension.entries.map { it.spn }.distinct().size==TruckSpnExtension.entries.size)
    }
    @Test fun newLabelsDoNotReplaceConflictingOriginalsOrInventMeasurements(){
        assertEquals("Массовый расход впускного воздуха",TruckStandardReference.spn(132))
        assertEquals("кг/ч",TruckSpnExtension.find(132)?.unit)
        assertNull(TruckSpnExtension.find(3562))
        assertNull(TruckSpnExtension.find(3241))
        assertNull(TruckSpnExtension.find(81))
        assertNull(TruckStandardReference.spn(520296))
        assertEquals("Температура газов на входе DPF",TruckStandardReference.spn(3242))
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00 FF 84 00 04 01 FF FF","3")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals(1,r.unknownCount)
        assertTrue(r.details.any { it.contains("Массовый расход впускного воздуха") })
        assertTrue(r.details.any { it.contains("не заводская диагностика") })
    }
}
