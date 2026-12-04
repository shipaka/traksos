package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniSystemArtworkTest {
    @Test fun allTruckSystemsHaveDistinctArtwork(){
        val art=TruckSystem.entries.map{miniTileArtwork(miniSystemLabel(it))}
        assertTrue(art.all{it!=null})
        assertEquals(TruckSystem.entries.size,art.toSet().size)
    }
    @Test fun historyReportSettingsAreDifferent(){
        val ids=listOf("HISTORY","REPORT","SETTINGS").map(::miniTileArtwork)
        assertTrue(ids.all{it!=null})
        assertEquals(3,ids.toSet().size)
    }
}
