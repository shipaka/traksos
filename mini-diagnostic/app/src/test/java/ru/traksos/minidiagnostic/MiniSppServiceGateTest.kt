package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSppServiceGateTest {
    @Test fun delayedOldStartCannotTerminateNewOwner() {
        for (phase in listOf(MiniSppPhase.CONNECTING,MiniSppPhase.CONNECTED)) {
            assertEquals(MiniSppServiceAction.IGNORE,MiniSppServiceGate.decide(1,2,2,phase,false))
            assertEquals(MiniSppServiceAction.IGNORE,MiniSppServiceGate.decide(1,1,2,phase,false))
        }
    }
    @Test fun staleNotificationCannotStopNewOwner() {
        assertEquals(MiniSppServiceAction.IGNORE,MiniSppServiceGate.decide(1,2,2,MiniSppPhase.CONNECTED,true))
        assertEquals(MiniSppServiceAction.IGNORE,MiniSppServiceGate.decide(2,-1,2,MiniSppPhase.CONNECTING,true))
        assertEquals(MiniSppServiceAction.STOP_CURRENT,MiniSppServiceGate.decide(2,2,2,MiniSppPhase.CONNECTED,true))
    }
    @Test fun validStartIsUniqueAndIdleServiceStops() {
        assertEquals(MiniSppServiceAction.START,MiniSppServiceGate.decide(2,1,2,MiniSppPhase.CONNECTING,false))
        assertEquals(MiniSppServiceAction.IGNORE,MiniSppServiceGate.decide(2,2,2,MiniSppPhase.CONNECTING,false))
        assertEquals(MiniSppServiceAction.IGNORE,MiniSppServiceGate.decide(2,2,2,MiniSppPhase.CONNECTED,false))
        for (phase in listOf(MiniSppPhase.IDLE,MiniSppPhase.FAILED)) {
            assertEquals(MiniSppServiceAction.STOP_IDLE,MiniSppServiceGate.decide(-1,-1,2,phase,false))
            assertEquals(MiniSppServiceAction.STOP_IDLE,MiniSppServiceGate.decide(1,-1,2,phase,true))
        }
    }
}
