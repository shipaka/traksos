package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939BenchDriverTest {
    private class Fake(private val firmware:String="3201",private val replies:List<String?> =
        listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02\r","*#\r","*#\r","*#\r","*1\r")) : AutocomMetadataPort {
        var time=0L
        var initDelay=0L
        var initReadMs=0L
        var chunkSize=3
        private var readyAt=0L
        var enabled=true
        val sent=mutableListOf<String>()
        val reads=mutableListOf<String>()
        var availabilityHook:(Int)->Int={it}
        var readHook:()->Unit={}
        private val rx=ArrayDeque<Byte>()
        private var next=0
        override fun connected()=enabled
        override fun available()=availabilityHook(if(time>=readyAt) rx.size else 0)
        override fun send(bytes:ByteArray) {
            val s=bytes.toString(Charsets.US_ASCII)
            sent.add(s)
            readyAt = if(s.startsWith("*65B_")) time + initDelay else time
            val reply=when(s) {
                "*20A\r" -> "*CDP+\r"
                "*201\r" -> "*"+firmware+"\r"
                else -> replies.getOrNull(next++)
            }
            reply?.toByteArray(Charsets.US_ASCII)?.forEach{rx.add(it)}
        }
        override fun receive(maxBytes:Int)=ByteArray(minOf(maxBytes,rx.size,chunkSize)){rx.removeFirst()}.also {
            reads.add(sent.last())
            if(sent.last().startsWith("*65B_")) time += initReadMs
            readHook()
        }
        fun run(pilot:Boolean=false,route:CdpJ1939Channel=CdpJ1939Route.CAN_6_14_250,stored:Boolean=false,parameters:Boolean=false)=CdpJ1939BenchDriver.run(this,{time},{time+=it},{enabled},activeDm1Only=pilot,route=route,includeStored=stored,includeParameters=parameters)
    }
    @Test fun benchPairAndControlUseOneExactRouteAndOnlyDm1() {
        val commands = mapOf(
            CdpIsolatedDm1.CAN_12_13_250 to "*65B_CD_250\r",
            CdpIsolatedDm1.CAN_12_13_500 to "*65B_CD_500\r",
            CdpIsolatedDm1.CONTROL_250 to "*65B_6E_250\r",
            CdpIsolatedDm1.CONTROL_500 to "*65B_6E_500\r"
        )
        check(CdpIsolatedDm1.entries.toSet() == commands.keys)
        check(commands.keys.map { it.event }.toSet().size == commands.size)
        for ((route, init) in commands) for (fw in listOf("3200", "3201")) {
            val p = Fake(fw, listOf("*1\r", "*2\r", "*00 00 FF 6E 00 03 02 FF FF\r", "*1\r"))
            p.chunkSize = 1
            val report = p.run(pilot = true, route = route)
            check(route.receivedDm1(report))
            check(commands.keys.filter { it.receivedDm1(report) } == listOf(route))
            check(p.sent == listOf("*20A\r", "*201\r", "*607\r", init, "*608V00_FE_CA\r", "*607\r"))
            check(report.reference?.results?.keys == setOf(CdpEmissionRead.DM1))
            check(route.event.matches(Regex("[A-Z0-9_]{1,64}")))
        }
    }

    @Test fun benchPairNeverEntersVehicleScanOrGeneralCommandSet() {
        check(CdpJ1939Route.entries.map { it.pins to it.kbps }.toSet() ==
            setOf("6/14", "3/11", "11/12").flatMap { listOf(it to 250, it to 500) }.toSet())
        for (route in CdpJ1939Route.entries) {
            for (speed in listOf(250, 500)) {
                check(CdpJ1939Envelope.wire("*65B_CD_" + speed, route) == null)
                check(CdpJ1939Envelope.wire("*65B_DC_" + speed, route) == null)
            }
        }
        for (route in CdpIsolatedDm1.entries) {
            val dm1 = CdpJ1939Envelope.request(CdpEmissionRead.DM1)
            val forbidden = CdpEmissionRead.entries.filter { it != CdpEmissionRead.DM1 }.map { CdpJ1939Envelope.request(it) } +
                CdpJ1939ParameterRead.entries.map { it.command } +
                CdpIsolatedDm1.entries.filter { it != route }.map { it.initCommand } +
                listOf("*65B_DC_250", "*65B_DC_500", "*65B_CD_125", dm1 + "\r", "*608V00_FE_D3")
            check(forbidden.all { CdpJ1939Envelope.wire(it, route) == null })
            check(CdpJ1939Envelope.wire(dm1, route, includeStored = true) == null)
            check(CdpJ1939Envelope.wire(dm1, route, includeParameters = true) == null)
            check(CdpJ1939Envelope.wire(dm1, route, extra = ExtraSnapshot.EXTENDED) == null)
            val p = Fake()
            check(runCatching { p.run(route = route) }.exceptionOrNull() is IllegalArgumentException)
            check(runCatching { p.run(true, route, stored = true) }.exceptionOrNull() is IllegalArgumentException)
            check(runCatching { p.run(true, route, parameters = true) }.exceptionOrNull() is IllegalArgumentException)
            check(p.sent.isEmpty())
        }
    }

    @Test fun benchPairStopsOnUnknownFirmwareRefusalTimeoutOrDisconnect() {
        for (route in listOf(CdpIsolatedDm1.CAN_12_13_250, CdpIsolatedDm1.CAN_12_13_500)) {
            val unknown = Fake("1622")
            check(!route.receivedDm1(unknown.run(true, route)))
            val identity = listOf("*20A\r", "*201\r")
            check(unknown.sent == identity)
            val start = identity + listOf("*607\r", route.initCommand + "\r")
            val refused = Fake(replies = listOf("*1\r", "*!\r", "*1\r"))
            check(!route.receivedDm1(refused.run(true, route)))
            check(refused.sent == start + "*607\r")
            val timeout = Fake(replies = listOf("*1\r", null))
            check(timeout.run(true, route).transportFailure == "RESPONSE_TIMEOUT")
            check(timeout.sent == start)
            val lost = Fake(replies = listOf("*1\r", "*2\r"))
            lost.readHook = { if (lost.sent.last() == start.last()) lost.enabled = false }
            check(lost.run(true, route).transportFailure == "CANCELLED_OR_DISCONNECTED")
            check(lost.sent == start)
        }
    }

    @Test fun benchPairNeedsDataAndConfirmedCloseEvenAfterAnAck() {
        val route = CdpIsolatedDm1.CAN_12_13_250
        for ((reply, close) in listOf("*#\r" to "*1\r", "*00 00 FF\r" to "*1\r", "*!\r" to "*1\r",
            "*00 00 FF 6E 00 03 02 FF FF\r" to null, "*00 00 FF 6E 00 03 02 FF FF\r" to "*!\r")) {
            val p = Fake(replies = listOf("*1\r", "*2\r", reply, close))
            check(!route.receivedDm1(p.run(true, route)))
            check(p.sent.count { it.startsWith("*65B") } == 1)
            check(p.sent.count { it.startsWith("*608") } == 1)
        }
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
    @Test fun firstConnectionFromModelToBothFaultLists(){
        for(option in MiniIncompleteProfiles.variants){
            val make=TruckCatalog.candidates.single{it.maker==option.make}
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,make,option.label,option.years.first,null))
            val routes=if(option.nine)MiniReadModels.routes(v) else {
                val offer=requireNotNull(MiniSelectedSae.offer(v))
                val chosen=listOf(CdpJ1939Route.CAN_6_14_250)
                check(!offer.allows(chosen,false,false) && offer.allows(chosen,true,false))
                check(MiniReadModels.routes(v).isEmpty())
                chosen
            }
            val plan=MiniAutoRead.resolve(v,null,routes) as MiniAutoRead.Network
            val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*03 00 FF BE 00 00 01\r","*1\r"))
            val scan=CdpJ1939AutoScan.adaptive(plan.routes,{true}){p.run(true,it,stored=true)}
            val ref=checkNotNull(scan.entries.single().report.reference)
            check(ref.closeConfirmed)
            check(p.sent.count{it.startsWith("*65B_")}==1 && "*65B_6E_250\r" in p.sent)
            check(p.sent.takeLast(3)==listOf("*608V00_FE_CA\r","*608V00_FE_CB\r","*607\r"))
            check((ref.results[CdpEmissionRead.DM1] as CdpJ1939Reply.Data).ecus.single().codes.single().spn==110)
            check((ref.results[CdpEmissionRead.DM2] as CdpJ1939Reply.Data).ecus.single().codes.single().spn==190)
        }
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

    @Test fun previewBeforeCloseWithoutExtraCommands() {
        val replies = listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r",
            "*00 FF FF FF 00 32 FF FF FF\r","*#\r","*#\r","*1\r")
        val baseline = Fake(replies = replies)
        baseline.run(pilot = true, parameters = true)
        val p = Fake(replies = replies)
        val events = mutableListOf<Pair<String, J1939SnapshotPreview>>()
        val r = CdpJ1939BenchDriver.run(p, { p.time }, { p.time += it }, { p.enabled },
            activeDm1Only = true, includeParameters = true, onParameter = { read, reply ->
                events.add(p.sent.last() to J1939SnapshotPreview(CdpJ1939Route.CAN_6_14_250, read, reply, p.time))
            })
        check(r.reference?.closeConfirmed == true)
        check(p.sent == baseline.sent)
        check(events.map { it.first } == CdpJ1939ParameterRead.entries.map { it.command + "\r" })
        val first = events.first().second
        check(first.body().contains("1600"))
        check(first.body().contains("недоступно"))
        check(first.age(first.receivedMs + 2100) == "2 с назад")
        check(events.last().second.body() == "Нет данных")
    }

    @Test fun failingPreviewDoesNotPreventCloseOrRetryInvalidReply() {
        val p = Fake(replies = listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*00 00 FF\r","*1\r"))
        var seen = 0
        val r = CdpJ1939BenchDriver.run(p, { p.time }, { p.time += it }, { p.enabled },
            activeDm1Only = true, includeParameters = true, onParameter = { _, _ ->
                seen++
                error("preview")
            })
        check(seen == 1)
        check(r.reference?.closeConfirmed == true)
        check(p.sent.takeLast(2) == listOf("*608V00_F0_04\r","*607\r"))
    }

    private val rpmReply = "*00 FF FF FF 00 32 FF FF FF\r"
    private fun seriesPort(samples: List<String>) = Fake(replies =
        listOf("*1\r", "*2\r", "*00 00 FF 6E 00 03 02 FF FF\r") + samples + listOf("*1\r"))

    private fun series(p: Fake, room: () -> Boolean = { true }) =
        CdpJ1939BenchDriver.run(p, { p.time }, { p.time += it }, { p.enabled },
            activeDm1Only = true, includeParameters = true,
            seriesRead = CdpJ1939ParameterRead.EEC1, roomForSample = room)

    @Test fun seriesIsBoundedAndUsesOneGroup() {
        val p = seriesPort(List(5) { rpmReply })
        val ref = checkNotNull(series(p).reference)
        check(ref.failure == null && ref.closeConfirmed)
        check(ref.series.size == 5 && p.time >= 4000)
        check(p.sent.takeLast(6) == List(5) { CdpJ1939ParameterRead.EEC1.command + "\r" } + "*607\r")
        check(ref.parameters.keys == setOf(CdpJ1939ParameterRead.EEC1))
    }

    @Test fun seriesStopsOnUnmatchedSourceOrEmptyReply() {
        for ((last, failure) in listOf(
            rpmReply.replace("*00", "*01") to "SERIES_SOURCE_UNCONFIRMED",
            "*#\r" to "SERIES_NO_DATA",
            "*00 00 FF\r" to "PARAMETER_INVALID_OR_ADAPTER_ERROR"
        )) {
            val p = seriesPort(listOf(rpmReply, last))
            val ref = checkNotNull(series(p).reference)
            check(ref.failure == failure && ref.closeConfirmed)
            if (failure == "SERIES_SOURCE_UNCONFIRMED") check(ref.rejectedSources == setOf(1))
            check(p.sent.count { it == CdpJ1939ParameterRead.EEC1.command + "\r" } == 2)
        }
    }

    @Test fun seriesStopsBeforeNextRequestIfStorageIsLow() {
        val p = seriesPort(listOf(rpmReply))
        val ref = checkNotNull(series(p) { false }.reference)
        check(ref.failure == "SERIES_STOPPED" && ref.closeConfirmed && ref.series.size == 1)
    }

    @Test fun cancellationDuringPauseSendsNothingFurther() {
        val p = seriesPort(listOf(rpmReply))
        val r = CdpJ1939BenchDriver.run(p, { p.time }, {
            p.time += it
            if (it == 50L && p.sent.lastOrNull() == CdpJ1939ParameterRead.EEC1.command + "\r") p.enabled = false
        }, { p.enabled }, activeDm1Only = true, includeParameters = true,
            seriesRead = CdpJ1939ParameterRead.EEC1)
        check(r.reference?.series?.size == 1)
        check(p.sent.last() == CdpJ1939ParameterRead.EEC1.command + "\r")
    }
    @Test fun recordedDelaysAndRejectionsOnAllSixRoutes() {
        // Durations from nine distinct support sessions, excluding duplicate ZIP exports.
        val delays = mapOf("6E_250" to listOf(7964,8311,7856,8204), "6E_500" to listOf(8167,7878,7896),
            "3B_250" to listOf(7902,8193,8004,7837,8321), "3B_500" to listOf(7905,7890,8286),
            "BC_250" to listOf(7851), "BC_500" to listOf(7891))
        var attempts=0
        for((id, values) in delays) {
            val route=CdpJ1939Route.entries.single { it.initCommand=="*65B_$id" }
            for(ms in values) {
                val fake=Fake(replies=listOf("*1\r","*!\r","*1\r"))
                fake.initDelay=ms.toLong()
                val report=fake.run(pilot=true,route=route)
                val result=CdpFieldDiagnostic.classify(report,route)
                check(result.stage==CdpFieldStage.INIT_REJECTED && result.closeAcknowledged)
                check(result.transportFailure==null && result.dm1ReplyMs==null)
                check(requireNotNull(result.initReplyMs) in ms.toLong()..(ms+19L))
                check(fake.sent==listOf("*20A\r","*201\r","*607\r","*65B_$id\r","*607\r"))
                attempts++
            }
        }
        check(attempts==17)
    }

    @Test fun nonCanonicalAcknowledgementsDoNotAdvanceScan() {
        val route=CdpJ1939Route.CAN_6_14_250
        val reset=Fake(replies=listOf("*1 \r"))
        check(reset.run(true).reference?.failure=="RESET_UNCONFIRMED" && reset.sent.size==3)
        val init=Fake(replies=listOf("*1\r","* 2\r","*1\r"))
        val bad=init.run(true)
        check(CdpFieldDiagnostic.classify(bad,route).stage==CdpFieldStage.INIT_UNKNOWN_REPLY)
        check(init.sent.none { it.startsWith("*608V") })
        val close=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 00 00 00 00\r","*1 \r"))
        val result=CdpFieldDiagnostic.classify(close.run(true),route)
        check(result.initReplyMs==0L && result.dm1ReplyMs==0L)
        check(!result.closeAcknowledged && result.stage==CdpFieldStage.DM1_PARTIAL)
    }

    @Test fun multiSourceRepliesAreIndependentOfSppChunkSize() {
        val sources = (0..63).toList()
        val dm1 = "*" + sources.joinToString("&") { "$it 0 255 110 0 3 2 255 255" } + "\r"
        val dm2 = "*" + sources.joinToString("&") { it.toString(16).padStart(2,'0') + " 00 FF BE 00 04 01" } + "\r"
        check(dm1.length > 1024 && dm2.length > 1024)
        for(route in CdpJ1939Route.entries) for(size in listOf(1,3,256)) {
            val p = Fake(replies=listOf("*1\r","*2\r",dm1,dm2,"*1\r"))
            p.chunkSize = size
            val report = p.run(true,route,stored=true)
            val session = checkNotNull(report.reference)
            check(report.transportFailure == null && session.closeConfirmed && session.failure == null)
            for((read,spn) in listOf(CdpEmissionRead.DM1 to 110, CdpEmissionRead.DM2 to 190)) {
                val ecus = (session.results[read] as CdpJ1939Reply.Data).ecus
                check(ecus.map { it.source } == sources && ecus.all { it.codes.single().spn == spn })
            }
            check(p.sent.size == 7)
        }
    }

    @Test fun deadlineIsForCrAndQuietGuardStillRejectsExtraInput() {
        val timely = Fake(replies=listOf("*1\r","*!\r","*1\r"))
        timely.initDelay = 11980
        val report = timely.run(true)
        check(report.transportFailure == null && report.initReplyMs == 11980L)
        check(report.reference?.failure == "INIT_UNCONFIRMED" && report.reference.closeConfirmed)
        check(timely.sent.none { it.startsWith("*608") })
        for(delay in listOf(20L,21L)) {
            val late = Fake(replies=listOf("*1\r","*2\r"))
            late.initDelay = 11980
            late.initReadMs = delay
            val failure = late.run(true)
            check(failure.transportFailure == "RESPONSE_TIMEOUT" && failure.initReplyMs == null)
            check(late.sent.size == 4)
        }
        val extra = Fake(replies=listOf("*1\r","*2\rX"))
        extra.initDelay = 11980
        val rejected = extra.run(true)
        check(rejected.transportFailure == "EXTRA_INPUT" && rejected.initReplyMs == null)
        check(extra.sent.size == 4)
    }

    @Test fun missingCrCannotExhaustMemoryOrHangWithStoppedClock() {
        val over = Fake(replies=listOf("*1\r","*" + "2".repeat(16385) + "\r"))
        over.chunkSize = 1
        check(over.run(true).transportFailure == "INVALID_FRAME" && over.sent.size == 4)
        val p = Fake(replies=listOf("*1\r","*2"))
        val report = CdpJ1939BenchDriver.run(p,{p.time},{
            if(p.sent.lastOrNull()?.startsWith("*65B_") != true) p.time += it
        },{true},activeDm1Only=true)
        check(report.transportFailure == "RESPONSE_TIMEOUT" && p.sent.size == 4)
    }
    private val dm1Command=CdpJ1939Envelope.request(CdpEmissionRead.DM1)+"\r"
    private val dm2Command=CdpJ1939Envelope.request(CdpEmissionRead.DM2)+"\r"
    private fun dm1Port()=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*1\r"))

    @Test fun cancelInsideAvailableDoesNotReadOrSendCleanup(){
        val p=dm1Port()
        p.availabilityHook={n->if(p.sent.lastOrNull()==dm1Command&&n>0)p.enabled=false;n}
        val r=p.run(pilot=true)
        check(r.transportFailure=="CANCELLED_OR_DISCONNECTED")
        check(r.reference?.results?.isEmpty()==true)
        check(r.reference?.closeConfirmed==false)
        check(dm1Command !in p.reads && p.sent.last()==dm1Command)
    }

    @Test fun deadlineDuringAvailabilityDoesNotStartRead(){
        val p=dm1Port()
        p.availabilityHook={n->if(p.sent.lastOrNull()==dm1Command&&n>0)p.time+=12000;n}
        val r=p.run(pilot=true)
        check(r.transportFailure=="RESPONSE_TIMEOUT")
        check(r.reference?.results?.isEmpty()==true)
        check(dm1Command !in p.reads && p.sent.last()==dm1Command)
        check(r.dm1ReplyMs==null)
    }

    @Test fun deadlineDuringPartialReceiveDoesNotReadAgain(){
        val p=dm1Port()
        p.chunkSize=1
        p.readHook={if(p.sent.lastOrNull()==dm1Command)p.time+=12000}
        val r=p.run(pilot=true)
        check(r.transportFailure=="RESPONSE_TIMEOUT")
        check(p.reads.count{it==dm1Command}==1)
        check(r.reference?.results?.isEmpty()==true && r.dm1ReplyMs==null)
        check(p.sent.last()==dm1Command)
    }

    @Test fun cancelledReceiveCannotAdoptEvenCompleteReply(){
        val p=dm1Port()
        p.chunkSize=256
        p.readHook={if(p.sent.lastOrNull()==dm1Command)p.enabled=false}
        val r=p.run(pilot=true)
        check(r.transportFailure=="CANCELLED_OR_DISCONNECTED")
        check(p.reads.count{it==dm1Command}==1)
        check(r.reference?.results?.isEmpty()==true && r.dm1ReplyMs==null)
        check(p.sent.last()==dm1Command)
    }

    @Test fun cancelledQuietTailRetainsPriorDm1ButRejectsDm2(){
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02 FF FF\r","*03 00 FF BE 00 00 01\r","*1\r"))
        p.chunkSize=256
        p.availabilityHook={n->
            if(p.sent.lastOrNull()==dm2Command&&n==0&&p.reads.lastOrNull()==dm2Command)p.enabled=false
            n
        }
        val r=p.run(pilot=true,stored=true)
        check(r.transportFailure=="CANCELLED_OR_DISCONNECTED")
        check(r.reference?.results?.get(CdpEmissionRead.DM1) is CdpJ1939Reply.Data)
        check(r.reference?.results?.containsKey(CdpEmissionRead.DM2)==false)
        check(r.reference?.closeConfirmed==false && p.sent.last()==dm2Command)
    }

    @Test fun negativeAvailabilityNeverBecomesNoData(){
        val p=dm1Port()
        p.availabilityHook={n->if(p.sent.lastOrNull()==dm1Command&&n>0)-1 else n}
        val r=p.run(pilot=true)
        check(r.transportFailure=="INVALID_AVAILABLE")
        check(r.reference?.results?.isEmpty()==true)
        check(dm1Command !in p.reads && p.sent.last()==dm1Command)
    }
    @Test fun validatedDtcCallbackRunsBeforeNextRequestAndSurvivesLaterTimeout(){
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02\r",null))
        val seen=mutableListOf<Pair<CdpEmissionRead,CdpJ1939Reply>>()
        val report=CdpJ1939BenchDriver.run(p,{p.time},{p.time+=it},{p.enabled},
            activeDm1Only=true,includeStored=true,onDtc={read,reply->
                // The next command must not be sent before the accepted read
                // has been handed to persistence.
                check(p.sent.last()==CdpJ1939Envelope.request(read)+"\r")
                seen.add(read to reply)
            })
        check(seen.map{it.first}==listOf(CdpEmissionRead.DM1))
        check((seen.single().second as CdpJ1939Reply.Data).ecus.single().codes.single().spn==110)
        check(report.transportFailure!=null && report.reference?.closeConfirmed==false)
        check(report.reference?.results?.get(CdpEmissionRead.DM1)==seen.single().second)
        check(p.sent.last()==CdpJ1939Envelope.request(CdpEmissionRead.DM2)+"\r")
    }

    @Test fun noDtcCallbackOnIncompleteOrExtraInput(){
        for(raw in listOf("*00 00 FF 6E 00 03 02","*00 00 FF 6E 00 03 02\r*2\r")){
            val p=Fake(replies=listOf("*1\r","*2\r",raw))
            val observed=mutableListOf<CdpEmissionRead>()
            val report=CdpJ1939BenchDriver.run(p,{p.time},{p.time+=it},{p.enabled},
                activeDm1Only=true,onDtc={read,_->observed.add(read)})
            check(observed.isEmpty())
            check(report.transportFailure!=null && report.reference?.closeConfirmed==false)
        }
    }
    @Test fun incompleteDm1RetainsEvidenceAndClosesBeforeAllFollowUps() {
        val cases = mapOf(
            "00 00 FF" to "только состояние ламп",
            "00 00 FF FF FF FF FF" to "неоднозначное",
            "00 01 FF 00 00 00 00" to "включённой лампе",
            "00 00 FF 6E 00 03 82" to "нераспознанные",
            "00 00 FF 6E 00 03 02&#" to "Пропущено",
            "00 00 FF 6E 00 03 02&03 00 FF" to "SA 3"
        )
        for (route in CdpJ1939Route.entries) for ((body, reason) in cases) {
            val p = Fake(replies=listOf("*1\r", "*2\r", "*$body\r", "*1\r"))
            val observed = mutableListOf<CdpJ1939Reply>()
            val r = CdpJ1939BenchDriver.run(p,{p.time},{p.time+=it},{p.enabled},
                activeDm1Only=true,route=route,includeStored=true,includeParameters=true,
                extra=ExtraSnapshot.SCANIA,onDtc={_,reply -> observed.add(reply)})
            val ref = checkNotNull(r.reference)
            check(ref.failure=="DM1_INCOMPLETE" && ref.closeConfirmed && r.transportFailure==null)
            check(ref.results[CdpEmissionRead.DM1] == observed.single())
            check(ref.steps[2].logicalReply==body)
            check(p.sent==listOf("*20A\r","*201\r","*607\r",route.initCommand+"\r","*608V00_FE_CA\r","*607\r"))
            val field = CdpFieldDiagnostic.classify(r,route)
            check(field.stage==CdpFieldStage.DM1_PARTIAL && reason in field.message()) { field.message() }
        }
    }

    @Test fun explicitZeroAllowsRequestedStoredReadAndParameters() {
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 00 00 00 00 FF FF\r",
            "*#\r","*#\r","*#\r","*#\r","*1\r"))
        val ref=checkNotNull(p.run(pilot=true,stored=true,parameters=true).reference)
        check(ref.failure==null && ref.closeConfirmed)
        check(ref.results[CdpEmissionRead.DM2]==CdpJ1939Reply.NoData && ref.parameters.size==3)
    }

    @Test fun adaptivePartialDm1ContinuesOnlyOnOtherConfirmedPairAfterExactClose() {
        val first=CdpJ1939Route.CAN_6_14_250
        val samePair=CdpJ1939Route.CAN_6_14_500
        val second=CdpJ1939Route.CAN_11_12_250
        for (body in listOf("00 00 FF","00 00 FF 6E 00 03 02&#")) {
            val p=Fake(replies=listOf("*1\r","*2\r","*$body\r","*1\r",
                "*1\r","*2\r","*03 00 FF BE 00 00 01\r","*#\r","*1\r"))
            val scan=CdpJ1939AutoScan.adaptive(linkedSetOf(first,samePair,second),{p.enabled}){p.run(true,it,true)}
            check(scan.complete && scan.entries.map{it.route}==listOf(first,second))
            check(scan.skipped==listOf(samePair))
            check(scan.entries.first().report.reference?.failure=="DM1_INCOMPLETE")
            check(scan.entries.first().report.reference?.results?.keys==setOf(CdpEmissionRead.DM1))
            check(scan.entries.last().report.reference?.results?.keys==setOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2))
            check(p.sent.filter{it.startsWith("*65B")}==listOf(first.initCommand+"\r",second.initCommand+"\r"))
            check(p.sent.count{it=="*608V00_FE_CB\r"}==1)
            val assessment=CdpRouteAssessment.from(scan)
            check(assessment.partial==listOf(first) && assessment.full.keys==setOf(second) && assessment.candidate==null)
        }
    }

    @Test fun adaptivePartialWithoutExactCloseOrValidFrameStopsOtherPairs() {
        val routes=linkedSetOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_11_12_250)
        for (replies in listOf(
            listOf("*1\r","*2\r","*00 00 FF\r",null),
            listOf("*1\r","*2\r","*00 00 FF\r","*1 \r"),
            listOf("*1\r","*2\r","*00 00 FF 6E\r","*1\r"),
            listOf("*1\r","*2\r","*! 0\r","*1\r"))) {
            val p=Fake(replies=replies)
            val scan=CdpJ1939AutoScan.adaptive(routes,{p.enabled}){p.run(true,it,true)}
            check(!scan.complete && scan.entries.size==1)
            check(p.sent.count{it.startsWith("*65B")}==1)
        }
    }
    @Test fun adaptiveOnlyPartialIsNotSuccessfulDiagnosticRead(){
        val route=CdpJ1939Route.CAN_6_14_250
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF\r","*1\r"))
        val scan=CdpJ1939AutoScan.adaptive(setOf(route),{p.enabled}){p.run(true,it)}
        check(scan.complete && scan.hasEcuData && !scan.hasCompleteEcuData)
        check(CdpRouteAssessment.from(scan).candidate==null)
    }

    @Test fun adaptiveStoredRefusalContinuesOnlyOnOtherConfirmedPair() {
        val first=CdpJ1939Route.CAN_6_14_250
        val samePair=CdpJ1939Route.CAN_6_14_500
        val second=CdpJ1939Route.CAN_11_12_250
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02\r","*!\r","*1\r",
            "*1\r","*2\r","*03 00 FF BE 00 00 01\r","*#\r","*1\r"))
        val scan=CdpJ1939AutoScan.adaptive(linkedSetOf(first,samePair,second),{p.enabled}){p.run(true,it,true)}
        check(scan.complete && scan.hasCompleteEcuData && scan.entries.map{it.route}==listOf(first,second))
        check(scan.skipped==listOf(samePair))
        val r=scan.entries.first().report
        val ref=checkNotNull(r.reference)
        check(ref.failure=="READ_INVALID_OR_ADAPTER_ERROR" && ref.closeConfirmed)
        check(ref.results[CdpEmissionRead.DM2]==CdpJ1939Reply.AdapterError)
        check((ref.results[CdpEmissionRead.DM1] as CdpJ1939Reply.Data).ecus.single().codes.single().spn==110)
        check(CdpFieldDiagnostic.classify(r,first).message().contains("Адаптер отклонил DM2"))
        check(p.sent.filter{it.startsWith("*65B")}==listOf(first.initCommand+"\r",second.initCommand+"\r"))
        check(p.sent.count{it=="*608V00_FE_CB\r"}==2)
        val assessment=CdpRouteAssessment.from(scan)
        check(assessment.partial==listOf(first) && assessment.full.keys==setOf(second) && assessment.candidate==null)
    }

    @Test fun adaptiveStoredAmbiguousOrUnclosedRefusalStops() {
        val routes=linkedSetOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_11_12_250)
        for(tail in listOf(
            listOf("*FF\r","*1\r"),
            listOf("*! 0\r","*1\r"),
            listOf("*! \r","*1\r"),
            listOf("*255\r","*1\r"),
            listOf(null),
            listOf("*!\r",null),
            listOf("*!\r","*!\r"),
            listOf("*!\r","*1 \r"))) {
            val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02\r")+tail)
            val scan=CdpJ1939AutoScan.adaptive(routes,{p.enabled}){p.run(true,it,true)}
            check(!scan.complete && scan.entries.size==1)
            check(p.sent.count{it.startsWith("*65B")}==1)
        }
    }

    @Test fun adaptiveOnlyStoredRefusalIsNotCompleteDtcReading() {
        val route=CdpJ1939Route.CAN_6_14_250
        val p=Fake(replies=listOf("*1\r","*2\r","*00 00 FF 6E 00 03 02\r","*!\r","*1\r"))
        val scan=CdpJ1939AutoScan.adaptive(setOf(route),{p.enabled}){p.run(true,it,true)}
        check(scan.complete && scan.hasEcuData && !scan.hasCompleteEcuData)
        check(CdpRouteAssessment.from(scan).candidate==null)
    }

    @Test fun allThreePairsReceiveSplitFramesAndKeepDistinctSources() {
        for(rate in listOf(250,500)) for(chunk in listOf(1,2,7,256)){
            val routes=CdpJ1939Route.entries.filter{it.kbps==rate}
            check(routes.map{it.pins}==listOf("6/14","3/11","11/12"))
            val p=Fake(replies=listOf(
                "*1\r","*2\r","*00 00 FF 6E 00 03 02&03 00 FF BE 00 00 01\r","*#\r","*1\r",
                "*1\r","*2\r","*!\r","*1\r",
                "*1\r","*2\r","*0 0 255 190 0 0 1\r","*#\r","*1\r"))
            p.chunkSize=chunk
            val scan=CdpJ1939AutoScan.adaptive(routes.toSet(),{p.enabled}){p.run(true,it,true)}
            check(scan.complete && scan.entries.map{it.route}==routes)
            val replies=scan.entries.map{checkNotNull(it.report.reference).results}
            fun data(i:Int)=(replies[i][CdpEmissionRead.DM1] as CdpJ1939Reply.Data).ecus
            check(data(0).map{it.source}==listOf(0,3))
            check(data(0).first().codes.single().spn==110)
            check(replies[1]==mapOf(CdpEmissionRead.DM1 to CdpJ1939Reply.AdapterError))
            check(data(2).single().source==0 && data(2).single().codes.single().spn==190)
            check(p.sent.count{it=="*608V00_FE_CB\r"}==2)
        }
    }

    @Test fun exactDm1RefusalSkipsSamePairAndRequiresCleanClose(){
        val routes=linkedSetOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500,CdpJ1939Route.CAN_3_11_250)
        for((reply,close) in listOf("*!\r" to "*1\r","*!\r" to null,"*!\r" to "*1 \r",
            "*! \r" to "*1\r","*FF\r" to "*1\r","*!" to null,"*!\r*2\r" to "*1\r")){
            val p=Fake(replies=listOf("*1\r","*2\r",reply,close,"*1\r","*!\r","*1\r"))
            val scan=CdpJ1939AutoScan.adaptive(routes,{p.enabled}){p.run(true,it,true)}
            val clean=reply=="*!\r" && close=="*1\r"
            check(scan.complete==clean && !scan.hasEcuData)
            check(scan.entries.map{it.route}==if(clean) listOf(routes.first(),routes.last()) else listOf(routes.first()))
            check(p.sent.none{it=="*608V00_FE_CB\r"})
        }
    }
}
