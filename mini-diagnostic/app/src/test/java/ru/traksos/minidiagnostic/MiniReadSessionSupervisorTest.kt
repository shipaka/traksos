package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReadSessionSupervisorTest {
    private val source=MiniParameterOrigin.DEMO
    private val health=MiniBluetoothHealth.READY
    private fun supervisor()=MiniReadSessionSupervisor(source,listOf(MiniChannel("a","A","бар")),
        openTimeoutMs=3000,closeTimeoutMs=2000)
    private fun connect(s:MiniReadSessionSupervisor,at:Long=0):Long{
        val token=s.start(at)!!.token
        assertTrue(s.opened(token,at))
        assertTrue(s.receive(token,source,at,mapOf("a" to 1.0)))
        return token
    }
    @Test fun noLiveStatusBeforeFirstValidParameter(){
        val s=supervisor()
        val id=s.start(0)!!.token
        assertEquals(MiniReadPhase.OPENING,s.phase)
        assertTrue(s.opened(id,100))
        assertEquals(MiniReadPhase.WAITING_DATA,s.phase)
        assertFalse(s.receive(id,source,200,mapOf("a" to null)))
        assertEquals(MiniSampleQuality.RECONNECTING,s.snapshot(200).quality)
        assertTrue(s.receive(id,source,300,mapOf("a" to 0.0)))
        assertEquals(MiniReadPhase.STREAMING,s.phase)
        assertEquals(0.0,s.sample(300).values["a"]!!,0.0)
    }
    @Test fun staleDataRequiresConfirmedCloseBeforeRetry(){
        val s=supervisor();val first=connect(s)
        val close=s.tick(2500,health,true) as MiniReadEffect.Close
        assertEquals(first,close.token)
        assertEquals(MiniSampleQuality.DATA_STALE,s.sample(2500).quality)
        assertFalse(s.receive(first,source,2600,mapOf("a" to 9.0)))
        assertNull(s.tick(3000,health,true))
        assertTrue(s.closed(first,3000,true))
        assertEquals(MiniReadPhase.BACKOFF,s.phase)
        assertNull(s.tick(4999,health,true))
        val next=s.tick(5000,health,true) as MiniReadEffect.Open
        assertNotEquals(first,next.token)
        assertFalse(s.opened(first,5000))
        assertTrue(s.opened(next.token,5000))
        assertFalse(s.receive(first,source,5100,mapOf("a" to 8.0)))
        assertTrue(s.receive(next.token,source,5100,mapOf("a" to 2.0)))
        assertEquals(2.0,s.sample(5100).values["a"]!!,0.0)
    }
    @Test fun bluetoothOffWaitsWithoutUsingRetryBudget(){
        val s=supervisor();val first=connect(s)
        assertTrue(s.tick(1000,MiniBluetoothHealth.OFF,true) is MiniReadEffect.Close)
        assertTrue(s.closed(first,1100,true))
        assertNull(s.tick(20000,MiniBluetoothHealth.OFF,true))
        assertEquals(0,s.attempt)
        assertTrue(s.tick(21000,health,true) is MiniReadEffect.Open)
        assertEquals(1,s.attempt)
    }
    @Test fun unconfirmedCloseBlocksAutomaticAndManualOpening(){
        val s=supervisor();val first=connect(s)
        s.failed(first,100,"IO")
        assertTrue(s.closed(first,200,false))
        assertEquals(MiniReadPhase.BLOCKED,s.phase)
        assertNull(s.start(10000))
        assertNull(s.tick(11000,health,true))
        assertNull(s.snapshot(11000).values["a"])
    }
    @Test fun closeDeadlineStillEnforcedInBackground(){
        val s=supervisor();connect(s)
        assertTrue(s.tick(100,health,false) is MiniReadEffect.Close)
        assertNull(s.tick(2100,health,false))
        assertEquals(MiniReadPhase.BLOCKED,s.phase)
        assertNull(s.start(2200))
    }
    @Test fun openTimeoutClosesAndRejectsLateOpen(){
        val s=supervisor();val id=s.start(0)!!.token
        assertFalse(s.opened(id,3000))
        assertTrue(s.tick(3000,health,true) is MiniReadEffect.Close)
        assertTrue(s.closed(id,3100,true))
        assertEquals(MiniReadPhase.BACKOFF,s.phase)
    }
    @Test fun repeatedFailuresExhaustThreeRetries(){
        val s=supervisor();var id=s.start(0)!!.token
        var now=0L
        for(delay in listOf(2000L,4000L,8000L)){
            s.failed(id,now,"IO")
            assertTrue(s.closed(id,now,true))
            now+=delay
            id=(s.tick(now,health,true) as MiniReadEffect.Open).token
        }
        s.failed(id,now,"IO");s.closed(id,now,true)
        assertEquals(MiniReadPhase.EXHAUSTED,s.phase)
        assertEquals(3,s.attempt)
        assertNull(s.tick(now+10000,health,true))
        assertNotNull(s.start(now+10001))
    }
    @Test fun retryBudgetResetsOnlyAfterStableFreshData(){
        val s=supervisor();val first=connect(s)
        s.failed(first,100,"IO");s.closed(first,100,true)
        val id=(s.tick(2100,health,true) as MiniReadEffect.Open).token
        s.opened(id,2100)
        s.receive(id,source,2100,mapOf("a" to 1.0))
        assertEquals(1,s.attempt)
        for(i in 1..5){
            val at=2100+i*1000L
            assertNull(s.tick(at,health,true))
            assertTrue(s.receive(id,source,at,mapOf("a" to 1.0)))
        }
        assertEquals(0,s.attempt)
    }
    @Test fun manualStopCancelsPendingRetryWithoutOpening(){
        val s=supervisor();val first=connect(s)
        s.failed(first,100,"IO");s.closed(first,100,true)
        assertNull(s.stop(200))
        assertEquals(MiniReadPhase.IDLE,s.phase)
        assertNull(s.tick(10000,health,true))
    }
}
