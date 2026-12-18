package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class J1939ReadSessionTest {
    private fun payload(pgn:Int,source:Int=0,empty:Boolean=false)=
        J1939ReadPayload(pgn,source,if(empty) byteArrayOf(0,-1,0,0,0,0) else
            byteArrayOf(0,-1,100,0,1,1))
    private class Port(var a:J1939ReadPayload?,var b:J1939ReadPayload?):J1939ReadPort {
        var requests=0
        var closed=0
        var failClose=false
        var failRead=false
        var observed=0
        var lastRequest:StandardCanRequest?=null
        override fun observeActive(source:Int):J1939ReadPayload? {
            observed++
            if(failRead)throw IllegalStateException()
            return a
        }
        override fun requestPrevious(request:StandardCanRequest):J1939ReadPayload? {
            requests++;lastRequest=request;return b
        }
        override fun close(){ closed++;if(failClose)throw IllegalStateException() }
    }
    @Test fun readsBothAndCloses(){
        val p=Port(payload(65226),payload(65227,empty=true))
        val r=J1939ReadSession.run(p,249,0)
        assertEquals(J1939ReadOutcome.COMPLETE,r.outcome)
        assertEquals(100,r.active!!.codes.single().spn)
        assertTrue(r.previous!!.explicitNoCodes)
        assertEquals(0x18EA00F9,p.lastRequest!!.id)
        assertEquals(1,p.closed)
    }
    @Test fun noResponseNotClean(){
        val p=Port(null,null);val r=J1939ReadSession.run(p,249,0)
        assertEquals(J1939ReadOutcome.NO_RESPONSE,r.outcome)
        assertNull(r.active);assertNull(r.previous);assertEquals(1,p.closed)
    }
    @Test fun rejectOtherSource(){
        val p=Port(payload(65226,source=3),payload(65227))
        val r=J1939ReadSession.run(p,249,0)
        assertEquals(J1939ReadOutcome.PARTIAL,r.outcome)
        assertNull(r.active);assertNotNull(r.previous)
    }
    @Test fun cancellationSkipsRequest(){
        val p=Port(payload(65226),payload(65227))
        val r=J1939ReadSession.run(p,249,0){p.observed==0}
        assertEquals(J1939ReadOutcome.CANCELLED,r.outcome)
        assertEquals(0,p.requests);assertEquals(1,p.closed)
        assertNull(r.active);assertNull(r.previous)
    }
    @Test fun cancellationDuringPreviousReadDiscardsLatePayload(){
        val p=Port(payload(65226),payload(65227))
        val r=J1939ReadSession.run(p,249,0){p.requests==0}
        assertEquals(J1939ReadOutcome.CANCELLED,r.outcome)
        assertNotNull(r.active);assertNull(r.previous)
        assertEquals(1,p.closed)
    }
    @Test fun closeFailureCannotBeComplete(){
        val p=Port(payload(65226),payload(65227));p.failClose=true
        assertEquals(J1939ReadOutcome.CLOSE_FAILED,J1939ReadSession.run(p,249,0).outcome)
        assertEquals(1,p.closed)
    }
    @Test fun transportFailureStillCloses(){
        val p=Port(null,null);p.failRead=true
        assertEquals(J1939ReadOutcome.TRANSPORT_ERROR,J1939ReadSession.run(p,249,0).outcome)
        assertEquals(0,p.requests);assertEquals(1,p.closed)
    }
    @Test fun invalidAddressNoTraffic(){
        val p=Port(null,null)
        assertEquals(J1939ReadOutcome.REJECTED,J1939ReadSession.run(p,0,0).outcome)
        assertEquals(0,p.observed);assertEquals(0,p.requests);assertEquals(1,p.closed)
    }
    @Test fun cancellationAfterActiveDecodeDiscardsObservation(){
        val p=Port(payload(65226),payload(65227))
        var checks=0
        val r=J1939ReadSession.run(p,249,0){++checks<3}
        assertEquals(J1939ReadOutcome.CANCELLED,r.outcome)
        assertNull(r.active)
        assertEquals(0,p.requests)
        assertEquals(1,p.closed)
    }
    @Test fun cancellationAfterPreviousDecodeRetainsOnlyAcceptedActive(){
        val p=Port(payload(65226),payload(65227))
        var checks=0
        val r=J1939ReadSession.run(p,249,0){++checks<5}
        assertEquals(J1939ReadOutcome.CANCELLED,r.outcome)
        assertNotNull(r.active)
        assertNull(r.previous)
        assertEquals(1,p.closed)
    }
}
