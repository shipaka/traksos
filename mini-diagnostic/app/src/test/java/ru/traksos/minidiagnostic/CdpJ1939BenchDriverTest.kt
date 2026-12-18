package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939BenchDriverTest {
    private class Fake(private val firmware:String="3201",private val replies:List<String?> =
        listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02\r","*#\r","*#\r","*#\r","*1\r")) : AutocomMetadataPort {
        var time=0L
        var enabled=true
        val sent=mutableListOf<String>()
        private val rx=ArrayDeque<Byte>()
        private var next=0
        override fun connected()=enabled
        override fun available()=rx.size
        override fun send(bytes:ByteArray) {
            val s=bytes.toString(Charsets.US_ASCII)
            sent.add(s)
            val reply=when(s) {
                "*20A\r" -> "*CDP+\r"
                "*201\r" -> "*"+firmware+"\r"
                else -> replies.getOrNull(next++)
            }
            reply?.toByteArray(Charsets.US_ASCII)?.forEach{rx.add(it)}
        }
        var onRead: (() -> Unit)? = null
        var reads=0
        fun injectInput(){rx.add(42.toByte())}
        override fun receive(maxBytes:Int):ByteArray {
            reads++
            val chunk=ByteArray(minOf(maxBytes,rx.size,3)){rx.removeFirst()}
            onRead?.invoke()
            return chunk
        }
        fun run(pilot:Boolean=false,route:CdpJ1939Route=CdpJ1939Route.CAN_6_14_250,stored:Boolean=false,parameters:Boolean=false)=CdpJ1939BenchDriver.run(this,{time},{time+=it},{enabled},activeDm1Only=pilot,route=route,includeStored=stored,includeParameters=parameters)
    }
    @Test fun boundedSameSocketIdentityAndSyntheticExchange() {
        val p=Fake()
        val r=p.run()
        check(r.transportFailure==null)
        val session=checkNotNull(r.reference)
        check(session.failure==null && session.closeConfirmed && session.results.size==4)
        check(p.sent.take(2)==listOf("*20A\r","*201\r"))
        check(p.sent.size==9 && p.sent.last()=="*607\r")
        check((session.results[CdpEmissionRead.DM12] as CdpJ1939Reply.Data).ecus.single().codes.single().spn==110)
    }
    @Test fun pilotOneReadOnlyAndStop() {
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*1\r"))
        val r=p.run(pilot=true)
        check(r.transportFailure==null && r.reference?.closeConfirmed==true)
        check(p.sent==listOf("*20A\r","*201\r","*607\r","*65B_6E_250\r","*608V00_FE_CA\r","*607\r"))
        check(r.reference?.results?.keys==setOf(CdpEmissionRead.DM1))
    }

    @Test fun ivecoCandidateRoutesUseExactCommandsAndStopOnNegative() {
        for (route in listOf(CdpJ1939Route.CAN_11_12_250, CdpJ1939Route.CAN_11_12_500)) {
            val p=Fake(replies=listOf("*1\r","*!\r","*1\r"))
            val r=p.run(pilot=true,route=route)
            check(p.sent==listOf("*20A\r","*201\r","*607\r","*65B_BC_${route.kbps}\r","*607\r"))
            check(r.reference?.failure=="INIT_UNCONFIRMED" && r.reference.closeConfirmed)
            check(r.reference.results.isEmpty())
        }
    }
    @Test fun wrongFirmwareNoBusCommands() {
        val p=Fake("1622")
        val r=p.run()
        check(r.reference==null && r.transportFailure=="IDENTITY_OR_FIRMWARE_UNCONFIRMED")
        check(p.sent==listOf("*20A\r","*201\r"))
    }
    @Test fun timeoutAndMalformedLatchPreventMoreWrites() {
        for (reply in listOf(null,"*2\n","*2\r*2\r")) {
            val p=Fake(replies=listOf("*1\r",reply))
            val r=p.run()
            check(r.transportFailure!=null && r.reference?.closeConfirmed==false)
            check(p.sent==listOf("*20A\r","*201\r","*607\r","*65B_6E_250\r"))
        }
    }
    @Test fun noRetryAfterUnexpectedLogicalInit() {
        val p=Fake(replies=listOf("*1\r","*12\r","*1\r"))
        val r=p.run()
        check(r.reference?.failure=="INIT_UNCONFIRMED")
        check(p.sent.last()=="*607\r" && p.sent.size==5)
    }
    @Test fun scansOnlyConfirmedRoutesAndContinuesAfterValidNoData() {
        val p=Fake(replies=listOf("*1\r","*2\r","*#\r","*1\r","*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*1\r"))
        val routes=setOf(CdpJ1939Route.CAN_3_11_500,CdpJ1939Route.CAN_6_14_250)
        val r=CdpJ1939AutoScan.run(routes,{p.enabled}){p.run(true,it)}
        check(r.complete && r.entries.map{it.route}==listOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_3_11_500))
        check(p.sent.filter{it.startsWith("*65B")}==listOf("*65B_6E_250\r","*65B_3B_500\r"))
        check(p.sent.count{it=="*607\r"}==4)
    }
    @Test fun scanAdvancesAfterExactNegativeAndConfirmedClose() {
        val p=Fake(replies=listOf("*1\r","*!\r","*1\r","*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*1\r"))
        val routes=setOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_11_12_250)
        val r=CdpJ1939AutoScan.run(routes,{p.enabled}){p.run(true,it)}
        check(r.complete && r.hasEcuData && r.entries.size==2)
        check(r.entries.first().report.reference?.failure=="INIT_UNCONFIRMED")
        check(r.entries.last().report.reference?.results?.get(CdpEmissionRead.DM1) is CdpJ1939Reply.Data)
        check(p.sent.filter{it.startsWith("*65B")}==listOf("*65B_6E_250\r","*65B_BC_250\r"))
        check(p.sent.count{it=="*608V00_FE_CA\r"}==1)
    }
    @Test fun allRejectedRoutesAreNotSuccessfulReads() {
        val p=Fake(replies=listOf("*1\r","*!\r","*1\r","*1\r","*!\r","*1\r"))
        val routes=setOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_11_12_250)
        val r=CdpJ1939AutoScan.run(routes,{p.enabled}){p.run(true,it)}
        check(r.complete && !r.hasEcuData && r.entries.size==2 && r.entries.all{it.report.reference?.results?.isEmpty()==true})
        check(p.sent.none{it.startsWith("*608")})
    }
    @Test fun unknownNegativeOrMissingCloseStopsScan() {
        for(replies in listOf(listOf("*1\r","*!bad\r","*1\r"),listOf("*1\r","*!\r",null),listOf("*1\r","*!\r","*0\r"))) {
            val p=Fake(replies=replies)
            val r=CdpJ1939AutoScan.run(CdpJ1939Route.entries.toSet(),{p.enabled}){p.run(true,it)}
            check(!r.complete && r.entries.size==1)
            check(p.sent.count{it.startsWith("*65B")}==1)
        }
    }
    @Test fun scanStopsAfterUnconfirmedTeardown() {
        val p=Fake(replies=listOf("*1\r","*2\r","*#\r",null))
        val r=CdpJ1939AutoScan.run(CdpJ1939Route.entries.toSet(),{p.enabled}){p.run(true,it)}
        check(!r.complete && r.entries.size==1)
        check(p.sent.count{it.startsWith("*65B")}==1)
    }
    @Test fun routeWireAllowlistIsPerRoute() {
        for(route in CdpJ1939Route.entries) {
            check(CdpJ1939Envelope.wire(route.initCommand,route)!=null)
            for(other in CdpJ1939Route.entries.filter{it!=route})
                check(CdpJ1939Envelope.wire(other.initCommand,route)==null)
            check(CdpJ1939Envelope.wire("*65B_7F_125",route)==null)
        }
    }
    @Test fun cancelledScanDoesNotStart() {
        val r=CdpJ1939AutoScan.run(setOf(CdpJ1939Route.CAN_6_14_250),{false}){error("must not exchange")}
        check(!r.complete && r.entries.isEmpty())
    }
    @Test fun storedReadIsSeparateAndOnlyAfterDm1Data() {
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*03 00 FF BE 00 00 01\r","*1\r"))
        val r=p.run(pilot=true,stored=true)
        check(r.transportFailure==null && r.reference?.closeConfirmed==true)
        val results=checkNotNull(r.reference).results
        check((results[CdpEmissionRead.DM1] as CdpJ1939Reply.Data).ecus.single().codes.single().spn==110)
        check((results[CdpEmissionRead.DM2] as CdpJ1939Reply.Data).ecus.single().codes.single().spn==190)
        check(p.sent.takeLast(3)==listOf("*608V00_FE_CA\r","*608V00_FE_CB\r","*607\r"))
    }
    @Test fun noDm2AfterNoDataOrInvalidDm1() {
        for(reply in listOf("*#\r","*FF\r","*2\r")) {
            val p=Fake(replies=listOf("*1\r","*2\r",reply,"*1\r"))
            val r=p.run(pilot=true,stored=true)
            check(r.reference?.closeConfirmed==true)
            check("*608V00_FE_CB\r" !in p.sent)
        }
    }
    @Test fun dm2TimeoutRetainsDm1AndStopsOtherRoutes() {
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r",null))
        val scan=CdpJ1939AutoScan.run(CdpJ1939Route.entries.toSet(),{p.enabled}){p.run(true,it,true)}
        check(!scan.complete && scan.entries.size==1)
        val ref=checkNotNull(scan.entries.single().report.reference)
        check(ref.results[CdpEmissionRead.DM1] is CdpJ1939Reply.Data)
        check(ref.results[CdpEmissionRead.DM2]==null && !ref.closeConfirmed)
        check(p.sent.last()=="*608V00_FE_CB\r")
    }
    @Test fun parameterSnapshotUsesSeparateParserAndRetainsDtc() {
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r",
            "*00 FF FF FF 00 32 FF FF FF\r","*#\r","*#\r","*1\r"))
        val r=p.run(pilot=true,parameters=true)
        val ref=checkNotNull(r.reference)
        check(ref.failure==null && ref.closeConfirmed)
        check(ref.results.keys==setOf(CdpEmissionRead.DM1))
        val data=ref.parameters[CdpJ1939ParameterRead.EEC1] as CdpJ1939ParameterReply.Data
        check(data.readings.single().values["rpm"]==1600.0)
        check(p.sent.takeLast(4)==listOf("*608V00_F0_04\r","*608V00_FE_EE\r","*608V00_FE_EF\r","*607\r"))
    }
    @Test fun parameterSnapshotStopsAfterUnknownFormat() {
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*00 00 FF\r","*1\r"))
        val r=p.run(pilot=true,parameters=true)
        val ref=checkNotNull(r.reference)
        check(ref.failure=="PARAMETER_INVALID_OR_ADAPTER_ERROR" && ref.closeConfirmed)
        check(ref.results[CdpEmissionRead.DM1] is CdpJ1939Reply.Data)
        check("*608V00_FE_EE\r" !in p.sent)
    }
    @Test fun noParametersWithoutDm1DataOrOptIn() {
        val p=Fake(replies=listOf("*1\r","*2\r","*#\r","*1\r"))
        check(p.run(pilot=true,parameters=true).reference?.parameters?.isEmpty()==true)
        check(CdpJ1939ParameterRead.entries.none{read->p.sent.contains(read.command+"\r")})
        for(read in CdpJ1939ParameterRead.entries) {
            check(CdpJ1939Envelope.wire(read.command)==null)
            check(CdpJ1939Envelope.wire(read.command,includeParameters=true)!=null)
        }
        check(CdpJ1939Envelope.wire("*608V00_FE_CC",includeParameters=true)==null)
    }
    @Test fun cancellationDuringReadStopsExchange() {
        val p=Fake()
        p.onRead={if(p.sent.size==4)p.enabled=false}
        val r=p.run()
        check(r.transportFailure=="CANCELLED_OR_DISCONNECTED")
        check(r.reference?.closeConfirmed==false)
        check(p.sent.size==4)
    }
    @Test fun lateReadCannotCompleteExchange() {
        val p=Fake()
        p.onRead={if(p.sent.size==4)p.time+=60_000L}
        val r=p.run()
        check(r.transportFailure=="RESPONSE_TIMEOUT")
        check(r.reference?.closeConfirmed==false)
        check(p.sent.size==4)
    }
    @Test fun trailingInputDoesNotTriggerAnotherReadOrWrite() {
        val p=Fake(replies=listOf("*1\r","*2\r*2\r"))
        var readsAtReply=0
        p.onRead={if(p.sent.size==4 && readsAtReply==0)readsAtReply=p.reads}
        val r=p.run()
        check(r.transportFailure=="EXTRA_INPUT")
        check(p.reads==readsAtReply)
        check(p.sent.size==4)
        check(r.reference?.closeConfirmed==false)
    }
    @Test fun scanExceptionPreservesEarlierRouteAndStops() {
        val p=Fake(replies=listOf("*1\r","*2\r","*#\r","*1\r"))
        var attempts=0
        val scan=CdpJ1939AutoScan.run(setOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_11_12_250),{true}){route->
            if(++attempts==1)p.run(true,route) else throw java.io.IOException("link")
        }
        check(!scan.complete)
        check(scan.entries.size==1)
        check(attempts==2)
    }
    @Test fun unexpectedInputDuringStagePreventsBusWrite(){
        val p=Fake()
        val r=CdpJ1939BenchDriver.run(p,{p.time},{p.time+=it},{p.enabled},stage={p.injectInput()})
        check(r.transportFailure!=null)
        check(p.sent==listOf("*20A\r","*201\r"))
    }
}
