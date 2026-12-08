package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReferencePerformanceTest {
    @Test fun snapshotIsReusedAndUnique(){
        val rows=TechBaseReferenceSnapshot.rows()
        assertTrue(rows.isNotEmpty())
        assertSame(rows,TechBaseReferenceSnapshot.rows())
        assertEquals(rows.size,rows.distinctBy{Triple(it.family,it.format,it.code)}.size)
    }
    @Test fun coverageMatchesDirectLookups(){
        val rows=MiniModelCoverageIndex.allTrucks()
        assertSame(rows,MiniModelCoverageIndex.allTrucks())
        assertEquals(TruckCatalog.candidates.sumOf{it.families.size},rows.size)
        for(row in rows){
            assertEquals(row,MiniModelCoverageIndex.forTruck(row.maker,row.model))
            assertFalse(row.liveVerified)
        }
    }
}
