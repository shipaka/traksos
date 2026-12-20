package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class J1939JournalReplayTest {
    companion object {
        internal fun hex(s:String)=s.toByteArray().joinToString(" "){"%02X".format(it)}
        internal const val ACTIVE="*00 00 FF 6E 00 03 02\r"
        internal const val SPEED="*00 00 00 00 00 32 FF FF FF\r"
        internal const val DM1="*608V00_FE_CA"
        internal const val DM2="*608V00_FE_CB"
        internal const val EEC1="*608V00_F0_04"
    }
    internal class Log(stored:Boolean=false,params:Boolean=true) {
        private val lines=mutableListOf("START UTC_EPOCH_MS=1 MODE=j1939pilot","0 EVENT SPP_CONNECTED")
        private var t=0L
        init {
            event(if(stored)"J1939_DM2_OPT_IN" else "J1939_DM1_ONLY")
            if(params)event("J1939_PARAMETER_SNAPSHOT_OPT_IN")
        }
        fun event(value:String){t+=120;lines.add("$t EVENT $value")}
        fun tx(cmd:String,reply:String?,split:Boolean=false,ok:Boolean=true,wait:Long=120,rxDelay:Long=5){
            t+=wait
            lines.add("$t TX_ATTEMPT "+hex("$cmd\r"))
            if(ok){t++;lines.add("$t EVENT TX_OK")}
            if(reply!=null){
                t+=rxDelay
                if(split && reply.length>2){
                    lines.add("$t RX "+hex(reply.take(2)))
                    t+=2
                    lines.add("$t RX "+hex(reply.drop(2)))
                }else lines.add("$t RX "+hex(reply))
            }
        }
        fun route(route:CdpJ1939Route=CdpJ1939Route.CAN_6_14_250,model:String="CDP+",
            fw:String="3201",reset:String="1",init:String="2",actual:CdpJ1939Route=route){
            event("J1939_ROUTE_"+route.name)
            tx("*20A","*$model\r",split=true)
            tx("*201","*$fw\r")
            tx("*607","*$reset\r")
            tx(actual.initCommand,"*$init\r")
        }
        fun finish(outcome:String="SPP_CONNECTED"):String {
            t+=120
            lines.add("$t END $outcome")
            return text()
        }
        fun text()=lines.joinToString("\n",postfix="\n")
    }
    @Test fun exactRouteAndSeparateSourceBeforeParameters(){
        val l=Log()
        l.route()
        l.tx(DM1,ACTIVE,split=true)
        l.tx(EEC1,SPEED,split=true)
        l.tx("*607","*1\r")
        l.route(CdpJ1939Route.CAN_3_11_500)
        l.tx(DM1,"*00 00 FF BE 00 00 01\r")
        l.tx(EEC1,"*00 00 00 00 00 3C FF FF FF\r")
        l.tx("*607","*1\r")
        val r=J1939JournalReplay.read(l.finish())
        assertFalse(r.incomplete)
        assertEquals(2,r.faults.size)
        assertTrue(r.faults.all{it.continued})
        assertEquals(listOf(110,190),r.faults.map{(it.reply as CdpJ1939Reply.Data).ecus.single().codes.single().spn})
        assertEquals(listOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_3_11_500),r.parameters.map{it.route})
        assertEquals(listOf(50,60),r.parameters.map{it.bytes[4].toInt()})
    }
    @Test fun handshakeAndRouteCannotBeInferredFromDtcOrParameterAlone(){
        for(l in listOf(
            Log().apply{route(model="OTHER")},
            Log().apply{route(fw="1622")},
            Log().apply{route(reset="0")},
            Log().apply{route(init="!")},
            Log().apply{route(actual=CdpJ1939Route.CAN_3_11_500)},
            Log().apply{event("J1939_ROUTE_CAN_6_14_250")}
        )){
            l.tx(DM1,ACTIVE)
            l.tx(EEC1,SPEED)
            l.tx("*607","*1\r")
            val r=J1939JournalReplay.read(l.finish())
            assertTrue(r.incomplete)
            assertTrue(r.faults.isEmpty())
            assertTrue(r.parameters.isEmpty())
        }
    }
    @Test fun cleanInitRejectionMayAdvanceButUnconfirmedCloseMayNot(){
        for(ack in listOf("*1\r",null)){
            val l=Log()
            l.route(init="!")
            l.tx("*607",ack)
            l.route(CdpJ1939Route.CAN_3_11_500)
            l.tx(DM1,ACTIVE)
            l.tx("*607","*1\r")
            val r=J1939JournalReplay.read(l.finish())
            assertEquals(if(ack==null)0 else 1,r.faults.size)
            assertEquals(ack==null,r.incomplete)
        }
    }
    @Test fun knownDtcBeforeFailedStoredRequestRemainsButTailIsNotConfirmed(){
        val l=Log(stored=true)
        l.route()
        l.tx(DM1,ACTIVE)
        l.tx(DM2,null,ok=false)
        val r=J1939JournalReplay.read(l.finish("FAILED"))
        assertTrue(r.incomplete)
        assertEquals(listOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2),r.faults.map{it.read})
        assertTrue(r.faults.first().continued)
        assertFalse(r.faults.last().continued)
        assertNull(r.faults.last().reply)
    }
    @Test fun rawDtcWithoutFollowingRequestRemainsCandidateOnly(){
        val l=Log()
        l.route()
        l.tx(DM1,ACTIVE)
        val r=J1939JournalReplay.read(l.finish("CANCELLED"))
        assertTrue(r.incomplete)
        assertFalse(r.faults.single().continued)
        assertTrue(r.faults.single().reply is CdpJ1939Reply.Data)
    }
    @Test fun sourceCannotCarryAcrossRouteOrUnmatchedResponse(){
        val l=Log()
        l.route()
        l.tx(DM1,ACTIVE)
        l.tx(EEC1,SPEED.replaceFirst("00","01"))
        l.tx("*607","*1\r")
        l.route(CdpJ1939Route.CAN_3_11_500)
        l.tx(DM1,ACTIVE.replaceFirst("00","01"))
        l.tx(EEC1,SPEED)
        l.tx("*607","*1\r")
        val r=J1939JournalReplay.read(l.finish())
        assertTrue(r.parameters.isEmpty())
        assertFalse(r.incomplete)
    }
    @Test fun optInsAndAllowedPgnAreNotGuessed(){
        for(c in listOf(EEC1,DM2,"*608V00_00_01")){
            val l=Log(params=false)
            l.route()
            l.tx(DM1,ACTIVE)
            l.tx(c,SPEED)
            l.tx("*607","*1\r")
            val r=J1939JournalReplay.read(l.finish())
            assertTrue(r.incomplete)
            assertFalse(r.faults.single().continued)
            assertTrue(r.parameters.isEmpty())
        }
    }
    @Test fun timeoutQuietGuardAndExtraFramePreventRecovery(){
        for((raw,delay,nextWait) in listOf(Triple(ACTIVE,10000L,120L),Triple(ACTIVE,5L,10L),
            Triple(ACTIVE+"*1\r",5L,120L),Triple("*10 11 12 13 14 15 16\r",5L,120L))){
            val l=Log()
            l.route()
            l.tx(DM1,raw,rxDelay=delay)
            l.tx(EEC1,SPEED,wait=nextWait)
            l.tx("*607","*1\r")
            val r=J1939JournalReplay.read(l.finish())
            assertTrue(r.incomplete)
            assertTrue(r.parameters.isEmpty())
        }
    }
    @Test fun duplicateTxConfirmationOrUnsentResponseCannotValidateCurrentRead(){
        val l=Log()
        l.route()
        l.tx(DM1,ACTIVE)
        l.event("TX_OK")
        l.tx(EEC1,SPEED)
        val r=J1939JournalReplay.read(l.finish("FAILED"))
        assertFalse(r.faults.single().continued)
        assertTrue(r.parameters.isEmpty())
        val unsent=Log().apply{route();tx(DM1,ACTIVE,ok=false);tx(EEC1,SPEED);tx("*607","*1\r")}
        val bad=J1939JournalReplay.read(unsent.finish("FAILED"))
        assertNull(bad.faults.single().reply)
        assertTrue(bad.parameters.isEmpty())
    }
    @Test fun earlierParameterRemainsWithTornEndButUnboundedTailDoesNot(){
        val l=Log()
        l.route()
        l.tx(DM1,ACTIVE)
        l.tx(EEC1,SPEED)
        l.tx("*607",null,ok=false)
        val r=J1939JournalReplay.read(l.text()+"20000 END FAI")
        assertTrue(r.incomplete)
        assertEquals(1,r.parameters.size)
        val last=Log().apply{route();tx(DM1,ACTIVE);tx(EEC1,SPEED)}
        val tail=J1939JournalReplay.read(last.finish("FAILED"))
        assertTrue(tail.parameters.isEmpty())
    }
    @Test fun archivedDtcViewShowsSourceAndCandidateDistinctionWithoutCsv(){
        val l=Log(stored=true,params=false)
        l.route()
        l.tx(DM1,ACTIVE)
        l.tx(DM2,"*03 00 FF BE 00 00 01\r")
        val rows=J1939JournalReplay.faultRows(J1939JournalReplay.read(l.finish("FAILED"))).joinToString("\n")
        assertTrue(rows.contains("сеанс неполный"))
        assertTrue(rows.contains("DM1 · SA 00"))
        assertTrue(rows.contains("SPN 110 · FMI 3 · OC 2"))
        assertTrue(rows.contains("последующая допустимая попытка записана"))
        assertTrue(rows.contains("DM2 · SA 03"))
        assertTrue(rows.contains("SPN 190 · FMI 0 · OC 1"))
        assertTrue(rows.contains("приём не подтверждён"))
    }
    @Test fun rawZeroAndNoDataNeverLookLikeAllClear(){
        for(raw in listOf("*00 00 FF 00 00 00 00\r","*#\r")){
            val l=Log(params=false)
            l.route()
            l.tx(DM1,raw)
            l.tx("*607","*1\r")
            val text=J1939JournalReplay.faultRows(J1939JournalReplay.read(l.finish())).joinToString("\n")
            assertFalse(text.contains("Ошибок нет"))
            assertTrue(text.contains("не подтверждено")||text.contains("не ноль ошибок"))
        }
    }
}
