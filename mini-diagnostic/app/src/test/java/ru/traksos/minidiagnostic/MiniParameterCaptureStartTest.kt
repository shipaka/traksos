package ru.traksos.minidiagnostic

import java.nio.file.Files
import java.util.UUID
import org.junit.Assert.*
import org.junit.Test

class MiniParameterCaptureStartTest {
    private fun recorder():MiniParameterRecorder{
        val channel=MiniParameterCatalog.graphs(TruckSystem.ENGINE).first().channels.first()
        return MiniParameterRecorder(MiniParameterOrigin.DEMO,TruckSystem.ENGINE,listOf(channel),10)
    }
    private fun append(r:MiniParameterRecorder,second:Int){
        assertTrue(r.accept(second*1000L,10000+second*1000L,emptyMap(),MiniSampleQuality.LINK_LOST))
    }
    @Test fun initialReservationFailsAtCapacityAndRecoversAfterDeletingOneSession(){
        val dir=Files.createTempDirectory("mini-preflight").toFile()
        try{
            val store=MiniParameterStore(dir)
            val r=recorder()
            append(r,0)
            val partial=r.checkpoint()
            val records=(0 until 50).map { store.save(partial,UUID.randomUUID().toString(),true) }
            val id=UUID.randomUUID().toString()
            assertEquals(MiniParameterStartResult.HISTORY_FULL,store.reserveInitial(partial,id))
            assertEquals(records.toSet(),store.files().toSet())
            assertTrue(store.delete(records.first()))
            assertEquals(MiniParameterStartResult.RESERVED,store.reserveInitial(partial,id))
            val reserved=store.files().single{it.name.contains(id)}
            assertTrue(reserved.name.endsWith(".partial.csv"))
            append(r,1)
            val complete=store.save(r.finish(2000),id)
            assertFalse(reserved.exists())
            assertTrue(complete.isFile)
            assertEquals(50,store.files().size)
        }finally{dir.deleteRecursively()}
    }

    @Test fun initialReservationWithBrokenStoreDoesNotPretendToStart(){
        val notDirectory=Files.createTempFile("mini-preflight","blocked").toFile()
        try{
            val r=recorder()
            append(r,0)
            assertEquals(MiniParameterStartResult.STORE_UNAVAILABLE,
                MiniParameterStore(notDirectory).reserveInitial(r.checkpoint(),UUID.randomUUID().toString()))
            assertTrue(notDirectory.isFile)
        }finally{notDirectory.delete()}
    }

}
