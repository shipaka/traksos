package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939EobdTest {
    private val route = CdpJ1939Route.CAN_6_14_250
    private val begin = listOf("*20A","*201","*60b","*203","*650","*652_9_8")
    private val close = listOf("*607","*203")
    private val dm1 = "*608V00_FE_CA"

    // A real inbox/driver, deterministic clock, one-byte RFCOMM fragments.
    private class Link : AutocomMetadataPort {
        val inbox = MiniSppInbox()
        var turn = checkNotNull(inbox.begin(j1939=true))
        val tx = mutableListOf<String>()
        var time=0L
        var online=true
        var cancelAt=Long.MAX_VALUE
        var protocol:String?="SAE J1939-21"
        var delay=0L
        var searchAt=0L
        var version="128"
        var directReply:String?="!"
        var directDm1:String?="#"
        var directClose="1"
        var directDelay=0L
        var directAt=0L
        val switches=mutableListOf<CdpJ1939Connection.Reason>()
        private var search=false
        var prepared="1"
        var closeAck="1"
        var data:String?="00 00 FF 6E 00 03 02 FF FF"
        var status="0 2278"
        var callbacks=0
        private var due=0L
        private var pending:ByteArray?=null
        override fun connected()=online
        override fun send(bytes:ByteArray) {
            val command=bytes.toString(Charsets.US_ASCII)
            check(command.endsWith("\r") && pending==null)
            val cmd=command.dropLast(1)
            tx.add(cmd)
            turn.beforeWrite(cmd=="*203",close=cmd=="*607")
            val reply = when(cmd) {
                "*20A" -> "CDP+"
                "*201" -> "3201"
                "*60b" -> version
                "*203" -> status
                "*65B_6E_250" -> {directAt=time;directReply}
                "*650" -> {search=true;prepared}
                "*652_9_8" -> {searchAt=time;protocol}
                "*608V00_FE_CA" -> if(search)data else directDm1
                "*607" -> if(!search && "*65B_6E_250" in tx)directClose else closeAck
                else -> error(cmd)
            }
            due=time+when(cmd){"*652_9_8"->delay; "*65B_6E_250"->directDelay; else->0L}
            pending=reply?.let { ("*"+it+"\r").toByteArray() }
        }
        override fun available():Int {
            if(time>=due) pending?.let { inbox.receive(it,it.size);pending=null }
            return turn.available()
        }
        override fun receive(maxBytes:Int)=ByteArray(1).also { check(turn.read(it)==1) }
        fun read(mode:CdpJ1939Connection=CdpJ1939Connection.EOBD,maySwitch:Boolean=true)=
            mode.run(CdpJ1939Route.CAN_6_14_250,
                ready={maySwitch && online && time<cancelAt && available()==0},
                switching={switches.add(it)}){ useSearch ->
                CdpJ1939BenchDriver.run(this,{time},{time+=it},{time<cancelAt},activeDm1Only=true,
                    eobd=useSearch,onDtc={r,_->check(r==CdpEmissionRead.DM1);callbacks++})
            }
        fun finish(report:CdpJ1939BenchReport) {
            if(CdpJ1939Recovery.needsSync(report))turn.parkNetwork()
            else turn.networkComplete(report.reference?.closeConfirmed==true && report.transportFailure==null)
            check(turn.finish(true))
        }
    }

    @Test fun delayedSearchValidatesProtocolReadsOnlyActiveAndPublishesBeforeClose(){
        for(delay in listOf(7960L,11980L)) {
            val s=Link().apply{this.delay=delay}
            val scan=CdpJ1939AutoScan.adaptive(setOf(route),{true}){s.read()}
            val r=scan.entries.single().report
            check(scan.complete && scan.hasCompleteEcuData)
            check(r.initReplyMs==delay && r.transportFailure==null && r.reference?.closeConfirmed==true)
            check(s.tx==begin+dm1+close && s.callbacks==1)
            check(CdpFieldDiagnostic.classify(r,route).stage==CdpFieldStage.DM1_CODES)
            s.finish(r)
            check(s.inbox.begin()?.needsSync==false)
        }
    }

    @Test fun recordedNoProtocolAndIsoCannotBecomeSuccessfulReads(){
        for(reply in listOf("1","FF","!","ISO 15765-4 (CAN 11-250)","ISO 27145-4 (CAN 29-500)",
                "SAE J1939-21 ","sae j1939-21","SAE J1939")) {
            val s=Link().apply { protocol=reply;delay=7980 }
            val scan=CdpJ1939AutoScan.adaptive(setOf(route),{true}){s.read()}
            val r=scan.entries.single().report
            check(!scan.hasEcuData && !scan.complete && r.reference?.closeConfirmed==true)
            check(s.tx==begin+close && s.callbacks==0)
            s.finish(r)
            check(s.inbox.begin()?.needsSync==false)
        }
    }

    @Test fun noSilentSwitchBetweenDirectAndEobdOrOtherContacts(){
        for(other in CdpJ1939Route.entries-route) {
            val s=Link()
            check(!CdpJ1939Eobd.eligible(setOf(other)) && !CdpJ1939Eobd.eligible(setOf(route,other)))
            check(runCatching{CdpJ1939BenchDriver.run(s,{0},{},{true},true,other,eobd=true)}.isFailure)
            check(s.tx.isEmpty())
        }
        for(cmd in listOf("*652","*652_8","*608V00_FE_CB","*65B_6E_250","*650\r*607"))
            check(CdpJ1939Eobd.wire(cmd)==null)
        val s=Link()
        check(runCatching{CdpJ1939BenchDriver.run(s,{0},{},{true},true,includeStored=true,eobd=true)}.isFailure)
        check(s.tx.isEmpty())
        s.version="121"
        check(s.read().reference?.failure=="EOBD_VERSION" && s.tx==begin.take(3))
    }

    @Test fun rejectedPreparationAndDm1NoDataLeaveLinkOpen(){
        val s=Link().apply{prepared="0"}
        val r=s.read()
        check(r.reference?.failure=="EOBD_PREPARE" && s.tx==begin.dropLast(1)+close)
        s.finish(r)
        s.turn=checkNotNull(s.inbox.begin(true))
        s.prepared="1";s.data="#"
        val retry=s.read()
        check(CdpFieldDiagnostic.classify(retry,route).stage==CdpFieldStage.READ_NO_DATA)
        s.finish(retry)
        check(s.inbox.begin()!=null)
    }

    @Test fun timeoutParksReaderAndLateFramesNeverEnterAnotherTurn(){
        val s=Link().apply {delay=12000}
        val r=s.read()
        check(s.time-s.searchAt==12000L && r.transportFailure=="RESPONSE_TIMEOUT")
        check(s.tx==begin && s.callbacks==0 && r.reference?.closeConfirmed==false)
        s.finish(r)
        check(s.inbox.begin()==null)
        val late="*SAE J1939-21\r".toByteArray()
        check(!s.inbox.receive(late,late.size))
        val fresh=checkNotNull(s.inbox.begin(j1939=true))
        check(fresh.needsSync && fresh.available()==0 && !s.inbox.receive(late,late.size))
        val commands=mutableListOf<String>()
        check(CdpJ1939Recovery.synchronize { cmd ->
            commands.add(cmd)
            fresh.beforeWrite(cmd=="*203",close=cmd=="*607")
            val reply=if(cmd=="*203")"*0 2278" else "*1"
            fresh.response(cmd,reply)
            reply
        })
        check(commands==listOf("*203","*607","*203"))
        fresh.synchronizedNetwork()
        check(fresh.finish(true) && s.inbox.begin()?.needsSync==false)
    }

    @Test fun lateAckOrBusyNeverAuthorizesAnotherVehicleRead(){
        for(raw in listOf("*1","*SAE J1939-21","*1 2278","*0 2278X","*00 00 FF")) {
            val sent=mutableListOf<String>()
            check(!CdpJ1939Recovery.synchronize {sent.add(it);raw})
            check(sent==listOf("*203"))
        }
        val s=Link().apply {closeAck="0"}
        val r=s.read()
        check(r.reference?.closeConfirmed==false && s.callbacks==1)
        s.finish(r)
        check(s.inbox.begin()==null)
        s.inbox.stop()
        check(s.inbox.begin(true)==null)
    }

    @Test fun cancellationAndCorruptFramesDoNotTriggerCleanupOrMoreTraffic(){
        val s=Link().apply{delay=11000;cancelAt=1100}
        check(s.read().transportFailure=="CANCELLED_OR_DISCONNECTED" && s.tx==begin)
        val bad=Link().apply{protocol="SAE J1939-21\r*1"}
        check(bad.read().transportFailure=="EXTRA_INPUT" && bad.tx==begin)
    }

    @Test fun automaticSearchNeverClaimsSelectedBitrate(){
        val r=Link().read()
        val ref=checkNotNull(r.reference)
        val raw=ref.results.getValue(CdpEmissionRead.DM1)
        val direct=identifiedNetworkRows(route,ref,false,true)
        val observed=CdpJ1939Eobd.observations(direct).single()
        check(observed.complete && observed.id=="EOBD_6_14/0")
        check("250" in checkNotNull(direct.single().originAt(0)).channel)
        check("250" !in checkNotNull(observed.originAt(0)).channel)
        val rows=J1939DtcSnapshotLog.rows(route,CdpEmissionRead.DM1,raw,auto=true)
        check(rows.isNotEmpty())
        for(row in rows){
            val text=checkNotNull(J1939DtcSnapshotLog.render(row))
            check("Автопоиск 6/14" in text && "250 кбит" !in text)
            check(J1939DtcSnapshotLog.render(row.replace("READ=DM1","READ=DM2"))==null)
        }
        check(runCatching{J1939DtcSnapshotLog.rows(route,CdpEmissionRead.DM2,raw,auto=true)}.isFailure)
        check(runCatching{J1939DtcSnapshotLog.rows(CdpJ1939Route.CAN_3_11_500,CdpEmissionRead.DM1,raw,auto=true)}.isFailure)
    }

    @Test fun actualIsoNameIsPreservedOnlyWhenRecognised(){
        val iso="ISO 15765-4 (CAN 29-250)"
        val s=Link().apply{protocol=iso}
        val report=s.read()
        check(iso in CdpFieldDiagnostic.classify(report,route).message())
        check(s.tx==begin+close)
        val unknown=Link().apply{protocol="PRIVATE_UNKNOWN_NAME"}
        check("PRIVATE_UNKNOWN_NAME" !in CdpFieldDiagnostic.classify(unknown.read(),route).message())
        check(dm1 !in unknown.tx)
    }

    @Test fun replayObservedSearchDelaysAndFamiliesWithoutVehicleRequest(){
        val samples=listOf(7957L to "1",7970L to "1",544L to "ISO 15765-4 (CAN 29-250)")
        for((ms,reply) in samples){
            val link=Link().apply{ protocol=reply; delay=ms }
            val result=link.read()
            val ref=checkNotNull(result.reference)
            check(ref.failure==if(reply=="1") "EOBD_NOT_FOUND" else "EOBD_OTHER_PROTOCOL")
            check(ref.closeConfirmed && link.tx==begin+close && link.callbacks==0)
            link.finish(result)
            check(link.inbox.begin()?.needsSync==false)
        }
    }

    private val direct=listOf("*20A","*201","*607","*65B_6E_250")

    @Test fun autoRetriesExactlyOnceOnSameSocketAfterCleanRefusalOrEmptyDm1(){
        for(ack in listOf("!","2")) {
            val s=Link().apply{directReply=ack}
            val sameTurn=s.turn
            val result=s.read(CdpJ1939Connection.AUTO)
            check(s.turn===sameTurn && s.turn.current())
            check(s.switches.single()==if(ack=="!") CdpJ1939Connection.Reason.REFUSED
                  else CdpJ1939Connection.Reason.NO_DATA)
            val first=if(ack=="!") direct else direct+dm1
            check(s.tx==first+"*607"+begin+dm1+close)
            check(CdpFieldDiagnostic.classify(result,route).stage==CdpFieldStage.DM1_CODES)
            s.finish(result)
            check(s.inbox.begin()?.needsSync==false)
        }
    }

    @Test fun directAndSearchOnlyStayIndependentAndPassingDataNeverCausesAnotherProbe(){
        val d=Link()
        d.finish(d.read(CdpJ1939Connection.DIRECT))
        check(d.tx==direct+"*607" && d.switches.isEmpty())
        val auto=Link().apply{directReply="2";directDm1="00 00 FF 00 00 00 00 FF FF"}
        val result=auto.read(CdpJ1939Connection.AUTO)
        check(CdpFieldDiagnostic.classify(result,route).stage==CdpFieldStage.DM1_ZERO_RECORD)
        check(auto.switches.isEmpty() && auto.tx==direct+dm1+"*607")
        auto.finish(result)
        val e=Link()
        e.finish(e.read(CdpJ1939Connection.EOBD))
        check(e.tx==begin+dm1+close && e.switches.isEmpty())
    }

    @Test fun malformedNegativeDataAndUncertainCloseNeverCauseFallback(){
        for(reply in listOf("!","FF","! ","# "," #","#&#","00 00 FF","UNKNOWN","00 00 FF 6E 00 03 02 FF FF")){
            val s=Link().apply{directReply="2";directDm1=reply}
            s.read(CdpJ1939Connection.AUTO)
            check(s.switches.isEmpty() && "*650" !in s.tx && s.tx.count{it==dm1}==1)
        }
        for(ack in listOf("! ","0","1","FF","Wrong cable!")){
            val s=Link().apply{directReply=ack}
            s.read(CdpJ1939Connection.AUTO)
            check(s.tx==direct+"*607" && s.switches.isEmpty())
        }
        val s=Link().apply{directClose="0"}
        s.finish(s.read(CdpJ1939Connection.AUTO))
        check(s.tx==direct+"*607" && s.inbox.begin()==null)
        val stopped=Link()
        stopped.read(CdpJ1939Connection.AUTO,maySwitch=false)
        check(stopped.tx==direct+"*607" && stopped.switches.isEmpty())
    }

    @Test fun timeoutOnEitherMethodDoesNotSendCleanupOrThirdAttempt(){
        for(first in listOf(true,false)){
            val s=Link().apply{if(first)directDelay=12000 else delay=12000}
            val result=s.read(CdpJ1939Connection.AUTO)
            check(result.transportFailure=="RESPONSE_TIMEOUT")
            check(s.tx==if(first)direct else direct+"*607"+begin)
            check(s.time-(if(first)s.directAt else s.searchAt)==12000L)
            s.finish(result)
            check(s.inbox.begin()==null)
            val recovery=checkNotNull(s.inbox.begin(true))
            check(recovery.needsSync && runCatching{recovery.beforeWrite(false)}.isFailure)
            recovery.parkNetwork()
            check(recovery.finish(true))
        }
    }

    @Test fun fallbackKeepsUnknownBitrateAndR5RecoveryBarrier(){
        val link=Link().apply{directReply="2"}
        val result=CdpJ1939AutoScan.adaptive(setOf(route),{true}){link.read(CdpJ1939Connection.AUTO)}
        check(result.complete && result.hasCompleteEcuData && link.switches.single()==CdpJ1939Connection.Reason.NO_DATA)
        val session=checkNotNull(result.entries.single().report.reference)
        val block=CdpJ1939Eobd.observations(identifiedNetworkRows(route,session,false,true)).single()
        check(block.id=="EOBD_6_14/0" && "250" !in checkNotNull(block.originAt(0)).channel)
        val timed=Link().apply{delay=12000}
        timed.finish(timed.read(CdpJ1939Connection.AUTO))
        check(timed.inbox.awaitingSync() && timed.inbox.begin()==null)
        val retry=checkNotNull(timed.inbox.begin(j1939=true))
        check(retry.needsSync && !retry.releaseUnsent())
        retry.parkNetwork()
        check(retry.finish(true) && timed.inbox.awaitingSync())
    }

    @Test fun failedSecondSearchLeavesLinkReusableWithoutCallingItZeroDtc(){
        val s=Link().apply{protocol="1";delay=7970}
        val result=s.read(CdpJ1939Connection.AUTO)
        check(result.reference?.failure=="EOBD_NOT_FOUND")
        check(s.tx==direct+"*607"+begin+close && s.callbacks==0)
        s.finish(result)
        check(s.inbox.begin()?.needsSync==false)
    }

    @Test fun automaticSearchCannotStartOnOtherRoutes(){
        for(other in CdpJ1939Route.entries-route){
            var calls=0
            val result=runCatching { CdpJ1939Connection.AUTO.run(other,{true},{}){calls++;error("TX")} }
            check(result.exceptionOrNull() is IllegalArgumentException && calls==0)
        }
    }
}
