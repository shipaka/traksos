package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReadLifecycleTest {
    @Test fun onlyAlreadyRunningReadMayFinishInBackground(){
        assertTrue(MiniReadLifecycle.keepOnBackground("j1939pilot",true))
        assertFalse(MiniReadLifecycle.keepOnBackground("j1939pilot",false))
        for(mode in listOf("link","j1939bench","mp3snapshot","scaniaS6","knorrTebs","wabcoTebs","identity","metadata","clear","")){
            assertFalse(MiniReadLifecycle.keepOnBackground(mode,true))
        }
    }

    @Test fun routeTerminalLabelsKeepPartialAndTransportFailureSeparate(){
        val route=CdpJ1939Route.CAN_11_12_500
        val field=CdpFieldOutcome(CdpFieldStage.DM1_PARTIAL,false,"RESPONSE_TIMEOUT",1,1)
        // Pure journal formatting needs neither adapter nor physical vehicle.
        val identity=AutocomMetadataDriver.run(object:AutocomMetadataPort {
            override fun connected()=false
            override fun available()=0
            override fun send(bytes:ByteArray) { error("NO_TX") }
            override fun receive(maxBytes:Int):ByteArray?=null
        },{0L},{},{false},identityOnly=true)
        val report=CdpJ1939BenchReport(identity,null,"RESPONSE_TIMEOUT")
        val events=MiniReadLifecycle.routeEvents(route,field,report)
        assertTrue(events.any{it.endsWith("DM1_PARTIAL")})
        assertTrue(events.any{it.endsWith("CLOSE_UNCONFIRMED")})
        assertTrue(events.any{it.endsWith("RESPONSE_TIMEOUT")})
        assertTrue(events.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
    }
}
