package ru.traksos.minidiagnostic

import java.io.File
import java.nio.file.Files
import java.util.UUID
import org.junit.Assert.*
import org.junit.Test

class MiniParameterHistoryFilterTest {
    private val demo=File("params-DEMO-100-a.csv")
    private val ecu=File("params-VERIFIED_ECU-200-b.csv")
    private val oldPartial=File("params-DEMO-300-c.partial.csv")
    private val partial=File("params-VERIFIED_ECU-400-d.partial.csv")
    private val files=listOf(oldPartial,partial,ecu,demo,File("other.csv"))

    @Test fun historyOnlyShowsEcuFilesIncludingTheirInterruptedRecordings(){
        assertEquals(listOf(partial,ecu),miniParameterHistoryPage(files,MiniParameterHistoryFilter.ALL,0).second)
        assertEquals(listOf(partial),miniParameterHistoryPage(files,MiniParameterHistoryFilter.RECOVERED,0).second)
        MiniParameterHistoryFilter.entries.forEach{filter->
            assertFalse(filter.matches(demo))
            assertFalse(filter.matches(oldPartial))
        }
    }

    @Test fun paginationClampsAfterDeletionAndFilter(){
        val many=(1..17).map{File("params-VERIFIED_ECU-$it-a.csv")}
        assertEquals(2,miniParameterHistoryPage(many,MiniParameterHistoryFilter.ALL,99).first)
        assertEquals(1,miniParameterHistoryPage(many,MiniParameterHistoryFilter.ALL,2).second.size)
        assertEquals(1,miniParameterHistoryPage(many.dropLast(1),MiniParameterHistoryFilter.ALL,2).first)
        assertEquals(0,miniParameterHistoryPage(many,MiniParameterHistoryFilter.RECOVERED,2).first)
        assertTrue(miniParameterHistoryPage(many,MiniParameterHistoryFilter.RECOVERED,2).second.isEmpty())
    }

    @Test fun filtersNeverChangeStoredOrdering(){
        assertEquals(listOf(partial,ecu),miniParameterHistoryPage(files,MiniParameterHistoryFilter.ALL,-1).second)
        assertEquals(listOf(ecu,partial),miniParameterHistoryPage(files.reversed(),MiniParameterHistoryFilter.ALL,0).second)
    }

    @Test fun previousFixturesRemainOnDiskAndDoNotDisplaceEcuHistoryOrSupportExport(){
        val dir=Files.createTempDirectory("mini-origin").toFile()
        try{
            val store=MiniParameterStore(dir)
            val archived=(1..MINI_PARAMETER_HISTORY_CAPACITY).map{n->
                val suffix=if(n%2==0)".partial.csv" else ".csv"
                File(dir,"params-DEMO-$n-"+UUID.randomUUID()+suffix).apply{writeText("fixture-$n")}
            }
            assertEquals(archived.size,store.files().size)
            assertTrue(store.ecuFiles().isEmpty())
            val sensor=MiniParameterCatalog.graphs(TruckSystem.ENGINE).first().channels.first()
            val recorder=MiniParameterRecorder(MiniParameterOrigin.VERIFIED_ECU,TruckSystem.ENGINE,listOf(sensor),10)
            assertTrue(recorder.accept(0L,1000L,mapOf(sensor.id to 1.5)))
            val id=UUID.randomUUID().toString()
            assertEquals(MiniParameterStartResult.RESERVED,store.reserveInitial(recorder.checkpoint(),id))
            val recovered=store.ecuFiles().single()
            assertTrue(recovered.name.endsWith(".partial.csv"))
            assertNull(miniRestoreParameterFile(store.ecuFiles(),archived.first().name))
            assertEquals(listOf(recovered),miniSupportParameterFiles(store.ecuFiles()))
            val saved=store.save(recorder.finish(10000L),id)
            assertFalse(recovered.exists())
            assertEquals(listOf(saved),store.ecuFiles())
            assertEquals(listOf(saved),miniSupportParameterFiles(store.ecuFiles()))
            archived.forEachIndexed{i,file->assertEquals("fixture-"+(i+1),file.readText())}
        }finally{dir.deleteRecursively()}
    }
}
