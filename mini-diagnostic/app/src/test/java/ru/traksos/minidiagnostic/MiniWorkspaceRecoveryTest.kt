package ru.traksos.minidiagnostic

import java.nio.file.Files
import java.util.UUID
import org.junit.Assert.*
import org.junit.Test

class MiniWorkspaceRecoveryTest {
    private fun recorder():MiniParameterRecorder{
        val channel=MiniParameterCatalog.graphs(TruckSystem.ENGINE).first().channels.first()
        return MiniParameterRecorder(MiniParameterOrigin.DEMO,TruckSystem.ENGINE,listOf(channel),10)
    }
    private fun append(r:MiniParameterRecorder,second:Int){
        assertTrue(r.accept(second*1000L,10000+second*1000L,emptyMap(),MiniSampleQuality.LINK_LOST))
    }
    @Test fun graphChoicesAreValidatedAndExplicitEmptyIsRespected(){
        val defaults=MiniWorkspacePreferences.selection(TruckSystem.ENGINE,null)
        assertEquals(setOf("rail","low_fuel","boost"),defaults)
        assertTrue(MiniWorkspacePreferences.selection(TruckSystem.ENGINE,"").isEmpty())
        assertEquals(setOf("rail","boost"),MiniWorkspacePreferences.selection(TruckSystem.ENGINE,"rail,unknown,rail,boost"))
        assertEquals(1,MiniWorkspacePreferences.duration(0))
        assertEquals(60,MiniWorkspacePreferences.duration(999))
    }
    @Test fun checkpointDoesNotFinishOrMutatePreviousSnapshot(){
        val r=recorder()
        append(r,0)
        val a=r.checkpoint()
        append(r,1)
        assertEquals(1,a.samples.size)
        assertTrue(a.stoppedEarly)
        assertEquals(2,r.checkpoint().samples.size)
        assertEquals(2,r.finish(2000).samples.size)
    }
    @Test fun interruptedCaptureIsRecoverableAcrossStoreInstances(){
        val dir=Files.createTempDirectory("mini-capture").toFile()
        try{
            val r=recorder(); val id=UUID.randomUUID().toString()
            append(r,0);append(r,1)
            val pending=MiniParameterStore(dir).save(r.checkpoint(),id,true)
            assertTrue(pending.name.endsWith(".partial.csv"))
            assertTrue(pending.readText().contains("LINK_LOST"))
            assertEquals(listOf(pending),MiniParameterStore(dir).files())
        }finally{dir.deleteRecursively()}
    }
    @Test fun olderCheckpointCannotOverwriteNewerOrFinal(){
        val dir=Files.createTempDirectory("mini-capture").toFile()
        try{
            val r=recorder();val id=UUID.randomUUID().toString()
            append(r,0)
            val old=r.checkpoint()
            append(r,1)
            val store=MiniParameterStore(dir)
            val pending=store.save(r.checkpoint(),id,true)
            val newer=pending.readText()
            store.save(old,id,true)
            assertEquals(newer,pending.readText())
            val completed=store.save(r.finish(2000),id)
            assertFalse(completed.name.endsWith(".partial.csv"))
            assertFalse(pending.exists())
            assertEquals(completed,store.save(old,id,true))
            assertEquals(listOf(completed),store.files())
            assertTrue(store.delete(completed))
            assertTrue(store.files().isEmpty())
        }finally{dir.deleteRecursively()}
    }
    @Test fun restoredModelMustBelongToCurrentCatalogue(){
        val families=listOf("FH","FM")
        assertEquals("FH",MiniWorkspacePreferences.restoredLabel("FH",families))
        assertNull(MiniWorkspacePreferences.restoredLabel("Actros",families))
        assertNull(MiniWorkspacePreferences.restoredLabel("FH",emptyList()))
        assertNull(MiniWorkspacePreferences.restoredLabel(null,families))
    }
    @Test fun staleVehicleSelectionCannotRestoreDeepDiagnosticScreen(){
        for(step in listOf(MiniMobileStep.SYSTEM,MiniMobileStep.FUNCTIONS,MiniMobileStep.DETAIL)){
            assertEquals(MiniMobileStep.VEHICLE,MiniWorkspacePreferences.restoredStep(step,false))
            assertEquals(step,MiniWorkspacePreferences.restoredStep(step,true))
        }
        assertEquals(MiniMobileStep.ADAPTER,MiniWorkspacePreferences.restoredStep(MiniMobileStep.ADAPTER,false))
    }
    @Test fun savedManualDeviceRequiresUniqueCurrentPairing(){
        val paired=listOf("00:11:22:33:44:55","00:11:22:33:44:66",null)
        assertEquals(1,MiniWorkspacePreferences.manualDeviceIndex("00:11:22:33:44:66",paired))
        assertNull(MiniWorkspacePreferences.manualDeviceIndex("00:11:22:33:44:77",paired))
        assertNull(MiniWorkspacePreferences.manualDeviceIndex(null,paired))
        assertNull(MiniWorkspacePreferences.manualDeviceIndex(paired[0],listOf(paired[0],paired[0])))
    }
}
