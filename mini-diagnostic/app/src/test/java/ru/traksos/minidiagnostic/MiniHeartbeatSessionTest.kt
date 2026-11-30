package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniHeartbeatSessionTest {
    private val key="ae2f8be655dd12e0cdb40e558b36b322ae8612475d8232c2acc843b6962dfd74".chunked(2).map{it.toInt(16).toByte()}.toByteArray()
    @Test fun exactFrameAndTwoWayExchange(){
        val p=MiniHeartbeatSession(key,true,0)
        val a=MiniHeartbeatSession(key,false,0)
        val first=p.next(1)!!
        assertEquals("01010100000001afeaa256bac2861f09eadd7e5c68897f576951af646dc423ea3d6a722d6823aa",
            first.joinToString(""){String.format(java.util.Locale.ROOT,"%02x",it.toInt() and 255)})
        assertTrue(a.accept(2,first))
        assertTrue(p.accept(3,a.next(2)!!))
        assertTrue(a.accept(4,p.next(4)!!))
        assertFalse(a.accept(5,first))
        assertNull(a.next(6))
    }
    @Test fun wrongDirectionTamperingAndSkippedSequenceClose(){
        val p=MiniHeartbeatSession(key,true,0)
        val first=p.next(1)!!
        assertFalse(p.accept(2,first))
        val a=MiniHeartbeatSession(key,false,0)
        val b=first.copyOf().also{it[38]=(it[38].toInt() xor 1).toByte()}
        assertFalse(a.accept(2,b))
        assertFalse(a.accept(3,first))
        val c=MiniHeartbeatSession(key,true,0)
        c.next(1)
        assertFalse(MiniHeartbeatSession(key,false,0).accept(2,c.next(2)!!))
    }
    @Test fun timeoutAndClockRollbackCannotReopen(){
        val p=MiniHeartbeatSession(key,true,0)
        assertNotNull(p.next(1999))
        assertNull(p.next(2000))
        assertFalse(p.tick(2001))
        val a=MiniHeartbeatSession(key,false,10)
        assertTrue(a.tick(11))
        assertFalse(a.tick(10))
        val b=MiniHeartbeatSession(key,false,0)
        b.close();assertNull(b.next(1))
    }
}
