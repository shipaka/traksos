package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MiniNavigationArtworkCoverageTest {
    @Test fun allReferenceAndVehicleCategoriesResolve(){
        val keys=listOf("TRUCK","TRAILER","TRUCK_DTC","TRAILER_DTC","DTC","REFERENCES","CONNECT","MODULES","PARTS","VCI","SERVICE_HERO","HISTORY","REPORT","SETTINGS")
        assertTrue(keys.all{miniTileArtwork(it)!=null})
        assertNotEquals(miniTileArtwork("TRUCK"),miniTileArtwork("TRAILER"))
        assertNotEquals(miniTileArtwork("TRUCK"),miniTileArtwork("SERVICE_HERO"))
        assertNotEquals(miniTileArtwork("CONNECT"),miniTileArtwork("MODULES"))
    }
    @Test fun fourDiagnosticAreasHaveDifferentArtwork(){
        val ids=MiniDiagnosticArea.entries.map{miniTileArtwork(miniDiagnosticAreaArt(it))}
        assertTrue(ids.all{it!=null})
        assertEquals(4,ids.toSet().size)
    }
}
