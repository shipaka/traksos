package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
import java.nio.file.Files
import java.io.ByteArrayOutputStream

class LiveTruckCardTest {
    @Test fun selectionSurvivesEarlyFailure(){
        val dir=Files.createTempDirectory("field").toFile()
        try {
            val journal=AutocomLocalJournal(dir)
            val session=journal.begin("j1939pilot",1700000000000L){10L}
            session.networkSelection("Scania R 2018\nBRAKE")
            assertTrue(journal.end(session,"FAILED","NO_REPLY"))
            val out=ByteArrayOutputStream()
            journal.exportTo(out)
            assertTrue(out.toString("UTF-8").contains("NO_REPLY | SELECTED Scania R 2018 BRAKE"))
        } finally { dir.deleteRecursively() }
    }
    @Test fun selectionDoesNotInferProprietaryProtocol(){
        assertEquals(ExtraSnapshot.COMMON,suggestedNetworkGroup("ENGINE"))
        assertEquals(ExtraSnapshot.BRAKE,suggestedNetworkGroup("BRAKES"))
        assertEquals(ExtraSnapshot.POWER,suggestedNetworkGroup("UNKNOWN"))
    }
}