package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TruckSpnCrossReferenceTest {
    @Test fun allNewRowsTraceToExactOwnedSignalsAndNoBaseDuplicates() {
        val rows=TruckSpnExtension.entries
        val newRows=rows.filter { it.scope.startsWith("Справочная привязка PGN") }
        assertTrue(newRows.size > 100)
        assertEquals(rows.size, rows.map { it.spn }.distinct().size)
        assertTrue(newRows.all { !TruckStandardReference.hasBaseSpn(it.spn) })
        assertTrue(newRows.all { row -> MiniJ1939Parameters.signals.any { s ->
            s.spn == row.spn && row.scope.contains("PGN "+s.pgn+" ")
        } })
        assertNull(TruckStandardReference.spn(3412))
        assertNull(TruckStandardReference.spn(1120))
        assertNull(TruckStandardReference.spn(4964))
        assertNull(TruckStandardReference.spn(520296))
        assertEquals("Давление моторного масла",TruckStandardReference.spn(100))
        println("SPN extension="+rows.size+" new cross-reference="+newRows.size+" units="+newRows.count { it.unit!=null })
    }
    @Test fun referenceIsNotManufacturerDiagnosisOrActualReading() {
        assertTrue(TruckStandardReference.spn(107)!!.contains("воздушном фильтре"))
        assertEquals("кПа",TruckSpnExtension.find(107)?.unit)
        assertTrue(TruckSpnExtension.note(107)!!.contains("не величина DTC"))
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,"00 FF 6B 00 04 01 FF FF","3")
        assertEquals(TruckReviewOutcome.RECORDS,r.outcome)
        assertEquals(1,r.unknownCount)
        assertTrue(r.details.any { it.contains("воздушном фильтре") })
    }
}
