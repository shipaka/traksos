package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReconnectPolicyTest {
    @Test fun boundedBackoff(){
        var r=MiniReconnectPolicy()
        var now=1000L
        for((i,wait) in listOf(2000L,4000L,8000L).withIndex()){
            r=r.afterFailure(now)
            assertEquals(now+wait,r.dueMs!!)
            assertFalse(r.ready(now+wait-1,MiniBluetoothHealth.READY,true,false,true))
            assertTrue(r.ready(now+wait,MiniBluetoothHealth.READY,true,false,true))
            r=r.begin()
            assertEquals(i+1,r.attempt)
            now+=wait
        }
        assertNull(r.afterFailure(now).dueMs)
    }
    @Test fun noRetryWhenBusyBackgroundOrUnpaired(){
        val r=MiniReconnectPolicy().afterFailure(0)
        assertFalse(r.ready(3000,MiniBluetoothHealth.READY,false,false,true))
        assertFalse(r.ready(3000,MiniBluetoothHealth.READY,true,true,true))
        assertFalse(r.ready(3000,MiniBluetoothHealth.READY,true,false,false))
        assertFalse(r.ready(3000,MiniBluetoothHealth.OFF,true,false,true))
        assertFalse(r.ready(3000,MiniBluetoothHealth.PERMISSION_REQUIRED,true,false,true))
        assertFalse(r.ready(3000,MiniBluetoothHealth.PAIRING_LOST,true,false,true))
        assertTrue(r.ready(3000,MiniBluetoothHealth.READY,true,false,true))
    }
    @Test fun shortLinkOpensDoNotRenewRetryBudget(){
        var attempt=0
        var now=1000L
        repeat(3){
            val next=MiniReconnectPolicy(attempt=attempt).afterFailure(now).begin()
            now+=10000L
            attempt=MiniReconnectPolicy.attemptAfterLinkLoss(next.attempt,now-30L,now)
            assertEquals(it+1,attempt)
        }
        assertNull(MiniReconnectPolicy(attempt=attempt).afterFailure(now).dueMs)
    }
    @Test fun onlyStableConnectionRenewsRetryBudget(){
        assertEquals(3,MiniReconnectPolicy.attemptAfterLinkLoss(3,100L,60099L))
        assertEquals(0,MiniReconnectPolicy.attemptAfterLinkLoss(3,100L,60100L))
        assertEquals(3,MiniReconnectPolicy.attemptAfterLinkLoss(3,null,100000L))
        assertEquals(2,MiniReconnectPolicy.attemptAfterLinkLoss(2,100L,99L))
        assertEquals(3,MiniReconnectPolicy.attemptAfterLinkLoss(99,null,0L))
    }
    @Test fun retainedServiceWaitsForBluetoothButStopsOnPairingOrPermissionLoss(){
        val due=2000L
        assertEquals(MiniServiceRetryDecision.WAIT,MiniReconnectPolicy.serviceRetry(1999L,due,MiniBluetoothHealth.READY))
        assertEquals(MiniServiceRetryDecision.RETRY,MiniReconnectPolicy.serviceRetry(due,due,MiniBluetoothHealth.READY))
        assertEquals(MiniServiceRetryDecision.WAIT,MiniReconnectPolicy.serviceRetry(3000L,due,MiniBluetoothHealth.OFF))
        assertEquals(MiniServiceRetryDecision.RETRY,MiniReconnectPolicy.serviceRetry(4000L,due,MiniBluetoothHealth.READY))
        assertEquals(MiniServiceRetryDecision.STOP,MiniReconnectPolicy.serviceRetry(due+60000,due,MiniBluetoothHealth.OFF))
        assertEquals(MiniServiceRetryDecision.STOP,MiniReconnectPolicy.serviceRetry(3000L,due,MiniBluetoothHealth.PAIRING_LOST))
        assertEquals(MiniServiceRetryDecision.STOP,MiniReconnectPolicy.serviceRetry(3000L,due,MiniBluetoothHealth.PERMISSION_REQUIRED))
    }
    @Test fun demoLossHasBoundedRecovery(){
        assertEquals(MiniSampleQuality.AVAILABLE,MiniParameterContinuity.demoQuality(0,null))
        assertEquals(MiniSampleQuality.LINK_LOST,MiniParameterContinuity.demoQuality(1000,1000))
        assertEquals(MiniSampleQuality.RECONNECTING,MiniParameterContinuity.demoQuality(3000,1000))
        assertEquals(MiniSampleQuality.AVAILABLE,MiniParameterContinuity.demoQuality(6000,1000))
    }
    @Test fun missingSamplesBreakPlotButRealZeroRemains(){
        val channel=MiniParameterCatalog.graphs(TruckSystem.ENGINE).first().channels.first()
        val r=MiniParameterRecorder(MiniParameterOrigin.DEMO,TruckSystem.ENGINE,listOf(channel),10)
        assertTrue(r.accept(0,10000,mapOf(channel.id to 850.0)))
        assertTrue(r.accept(1000,11000,mapOf(channel.id to 850.0),MiniSampleQuality.LINK_LOST))
        assertTrue(r.accept(2000,12000,emptyMap(),MiniSampleQuality.RECONNECTING))
        assertTrue(r.accept(3000,13000,mapOf(channel.id to 0.0)))
        assertTrue(r.accept(4000,14000,mapOf(channel.id to 900.0)))
        val report=r.finish(5000)
        assertEquals(5,report.samples.size)
        assertNull(report.samples[1].values[channel.id])
        assertNull(MiniParameterContinuity.plotValue(report.samples[1],channel.id))
        assertNull(MiniParameterContinuity.plotValue(report.samples[2],channel.id))
        assertFalse(MiniParameterContinuity.connects(report.samples[0],report.samples[1],channel.id))
        assertFalse(MiniParameterContinuity.connects(report.samples[2],report.samples[3],channel.id))
        assertTrue(MiniParameterContinuity.connects(report.samples[3],report.samples[4],channel.id))
        assertEquals(0.0,MiniParameterContinuity.plotValue(report.samples[3],channel.id)!!,0.0)
        assertFalse(MiniParameterContinuity.connects(report.samples[3],report.samples[4].copy(elapsedMs=6000L),channel.id))
        assertEquals(0.0,report.samples[3].values[channel.id]!!,0.0)
        assertEquals(900.0,report.samples[4].values[channel.id]!!,0.0)
        val csv=MiniParameterCsv.encode(report)
        assertTrue(csv.contains("\"LINK_LOST\";\"\""))
        assertTrue(csv.contains("\"RECONNECTING\";\"\""))
        assertTrue(csv.contains("\"AVAILABLE\";\"0.0000\""))
    }

    @Test fun journalIssueDisarmsRetryRegardlessOfLocalizedMessage() {
        for(message in listOf("I/O error","Storage full","Не удалось записать","")) {
            val result=MiniBenchResult(MiniBenchOutcome.FAILED,message,journalIssue=true)
            for(attempt in 0..MiniReconnectPolicy.DELAYS.size) {
                val r=MiniReconnectPolicy(attempt=attempt,dueMs=100L)
                    .afterFailure(200L,result.journalIssue)
                assertNull(r.dueMs)
                assertFalse(r.ready(Long.MAX_VALUE,MiniBluetoothHealth.READY,true,false,true))
                assertEquals(attempt,r.attempt)
            }
        }
    }
    @Test fun ordinaryTransportFailureStillUsesBoundedBackoff() {
        val result=MiniBenchResult(MiniBenchOutcome.FAILED,"transport")
            .journalFinalized(true,"saved","failed")
        val r=MiniReconnectPolicy().afterFailure(100L,result.journalIssue)
        assertEquals(2100L,r.dueMs!!)
        assertTrue(r.ready(2100L,MiniBluetoothHealth.READY,true,false,true))
        val failedWrite=result.journalFinalized(false,"saved","failed")
        assertNull(r.afterFailure(2200L,failedWrite.journalIssue).dueMs)
    }
}
