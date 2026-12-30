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
            turn.beforeWrite(cmd=="*203")
            val reply = when(cmd) {
                "*20A" -> "CDP+"
                "*201" -> "3201"
                "*60b" -> version
                "*203" -> status
                "*650" -> prepared
                "*652_9_8" -> {searchAt=time;protocol}
                "*608V00_FE_CA" -> data
                "*607" -> closeAck
                else -> error(cmd)
            }
            due=time+if(cmd=="*652_9_8")delay else 0
            pending=reply?.let { ("*"+it+"\r").toByteArray() }
        }
        override fun available():Int {
            if(time>=due) pending?.let { inbox.receive(it,it.size);pending=null }
            return turn.available()
        }
        override fun receive(maxBytes:Int)=ByteArray(1).also { check(turn.read(it)==1) }
        fun read()=CdpJ1939BenchDriver.run(this,{time},{time+=it},{time<cancelAt},activeDm1Only=true,
            eobd=true,onDtc={r,_->check(r==CdpEmissionRead.DM1);callbacks++})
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
            fresh.beforeWrite(cmd=="*203")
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
}
