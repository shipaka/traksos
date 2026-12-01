package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TechBaseReferenceSnapshotTest {
    @Test fun combinesWithoutCrossFamilyCollisions() {
        val rows=TechBaseReferenceSnapshot.rows()
        assertEquals(TruckReferenceExport.rows().size+BendixAdvancedTrailerReference.exportRows().size+ReeferAlarmReference.exportRows().size+HeaterReference.exportRows().size+LegacyTrailerReferenceExport.rows().size,rows.size)
        assertEquals(rows.size,rows.distinctBy{Triple(it.family,it.format,it.code)}.size)
        val same=rows.filter{it.code=="00068" && it.family.startsWith("auxiliary:")}
        assertEquals(2,same.size)
        assertNotEquals(same[0].description,same[1].description)
        assertEquals(rows,TechBaseReferenceSnapshot.rows())
    }
}
