package ru.traksos.minidiagnostic

import org.junit.Test

class MiniNetworkIdentityIntegrationTest {
    private val route=CdpJ1939Route.CAN_6_14_250
    private val profile=ExtraSnapshot.IDENTITY
    private fun wire(sa:Int,s:String)=
        (listOf(sa)+s.map{it.code}).joinToString(" "){it.toString(16).padStart(2,'0')}

    @Test fun liveIdentityUsesSameRouteAndDm1SourceAsCard() {
        val commands=mutableListOf<String>()
        val report=CdpJ1939ReferenceSession.run({ frame,_ ->
            val cmd=frame.decodeToString().trim()
            commands.add(cmd)
            when(cmd) {
                "*607" -> "1"
                route.initCommand -> "2"
                "*608V00_FE_CA","*608V00_FE_CB" -> "03 00 FF 00 00 00 00&0B 00 FF 00 00 00 00"
                profile.request(64965) -> wire(11,"X3*PRIVATE*LOCATION*ABS*TEST*")+"&"+
                    wire(3,"B7*SECRET*LOCATION*GEAR*TEST*")
                profile.request(65259) -> wire(3,"ACME*MODEL-3*SERIAL*UNIT*OTHER*")+" FF FF&"+
                    wire(5,"ACME*UNKNOWN***")
                profile.request(65242) -> wire(11,"\u0001PRIVATE*")
                profile.request(60928) -> "03 91 A2 60 24 11 03 00 10&2F C8 D9 60 24 00 23 00 10"
                else -> error(cmd)
            }
        },activeDm1Only=true,route=route,includeStored=true,includeParameters=true,extra=profile)
        check(commands==listOf("*607",route.initCommand,"*608V00_FE_CA","*608V00_FE_CB")+
            profile.keys.map(profile::request)+listOf("*607"))
        check(report.failure==null && report.closeConfirmed)
        check(report.identityBySource.keys==setOf(3,11))
        val rows=identifiedNetworkRows(route,report,true,true)
        check(report.otherIdentities.keys==setOf(5,47))
        check(rows.size==4 && rows.filterNot{it.linkOnly}.size==2)
        val nameOnly=rows.single{it.id.endsWith("/47")}
        check(nameOnly.linkOnly && nameOnly.responded && !nameOnly.listRead && !nameOnly.complete)
        check("NAME" in nameOnly.ecuIdentity.orEmpty() && "Ошибок нет" !in nameOnly.summary)
        check(nameOnly.parameterRoute(listOf(route))==null && nameOnly.repeatLine(listOf(route))==null)
        check("C8 D9 60 24" !in report.toString() && "91 A2 60 24" !in report.toString())
        check(rows.filterNot{it.linkOnly}.all{it.complete && it.codes.isEmpty()})
        val selector=rows.single{it.id.endsWith("/5")}
        check(selector.linkOnly && !selector.listRead && !selector.complete && selector.responded)
        check("UNKNOWN" in selector.ecuIdentity.orEmpty() && "Ошибок нет" !in selector.summary)
        check(selector.parameterRoute(listOf(route))==null && selector.repeatLine(listOf(route))==null)
        val abs=checkNotNull(rows.single{it.id.endsWith("/11")}.ecuIdentity)
        val gear=checkNotNull(rows.single{it.id.endsWith("/3")}.ecuIdentity)
        check("X3" in abs && "ABS" in abs && "Полей ПО 1" in abs && "MODEL-3" !in abs)
        check("B7" in gear && "GEAR" in gear && "MODEL-3" in gear && "X3" !in gear)
        check("NAME" in gear && "NAME" !in abs)
        for(privateValue in listOf("LOCATION","SECRET","PRIVATE","UNKNOWN","SERIAL","UNIT","OTHER"))
            check(privateValue !in gear && privateValue !in abs)
        check(identifiedNetworkRows(CdpJ1939Route.CAN_3_11_250,report,true,true).none{it.ecuIdentity!=null})
        check(identifiedNetworkRows(route,report,true,false).none{it.complete})
    }

    @Test fun oneMalformedGroupDoesNotDropEarlierResultsOrPublishItsValidPrefix() {
        val report=CdpJ1939ReferenceSession.run({ frame,_ ->
            when(val cmd=frame.decodeToString().trim()) {
                "*607" -> "1"
                route.initCommand -> "2"
                "*608V00_FE_CA" -> "03 00 FF 00 00 00 00"
                profile.request(64965) -> wire(3,"B7***GEAR*TEST*")
                profile.request(65259) -> wire(3,"ACME*MODEL-3***")+"&"+wire(3,"ACME*MODEL-4***")
                else -> error(cmd)
            }
        },activeDm1Only=true,includeParameters=true,extra=profile)
        check(report.failure=="EXTRA_INVALID" && report.closeConfirmed)
        val row=identifiedNetworkRows(route,report,false,true).single()
        val label=checkNotNull(row.ecuIdentity)
        check("B7" in label && "MODEL" !in label && !row.complete && !row.listRead)
        check(profile.decode(64965,wire(3,"*PRIVATE*LOCATION***"),setOf(3))==null)
        check(profile.decode(65259,wire(3,"**PRIVATE*UNIT*"),setOf(3))==null)
        check(profile.decode(65242,wire(3,"\u0001*"),setOf(3))==null)
    }

    @Test fun fixedProfileCannotOpenOtherQueries() {
        val other=CdpEmissionRead.DM12
        check(CdpJ1939Envelope.wire(CdpJ1939Envelope.request(other),includeParameters=true,extra=profile)==null)
        check(CdpJ1939Envelope.wire("*608V00_FE_EC",includeParameters=true,extra=profile)==null)
        check(CdpJ1939Envelope.wire("*608V00_EE_00",includeParameters=true,extra=profile)!=null)
        check(CdpJ1939Envelope.wire("*608V00_EE_FF",includeParameters=true,extra=profile)==null)
        check(ExtraSnapshot.entries.filter{it.permits("*608V00_EE_00")}==listOf(profile))
        check(MiniNetworkIdentity.j1939(3,60928,byteArrayOf(1,0,96,36,17,5,9,0))==null)
        check(MiniNetworkIdentity.j1939(3,60928,byteArrayOf(1,0,96,36,17,5,8,0)).fields[0]=="291")
        val vin=MiniNetworkIdentity.j1939(3,65260,"ABCDEF12345678901*".encodeToByteArray())
        check(vin.kind=="VIN_PRESENT" && vin.fields.isEmpty())
    }

    private fun checked(values:List<Int>)=(values+((-values.sum()) and 255)).map{it.toByte()}.toByteArray()
    private fun ByteArray.hex()=joinToString(" "){(it.toInt() and 255).toString(16).padStart(2,'0')}

    @Test fun componentPreservesBothMidsWithoutExportingTheSerialOrInventingAnEmptyList() {
        val data=listOf(136)+"AC   *X1*PRIVATE".map{it.code}
        val frame=checked(listOf(144,243,data.size)+data)
        val result=TruckOfflineReview.decode(TruckOfflineProtocol.J1587,frame.hex())
        check(result.identificationOnly && result.outcome!=TruckReviewOutcome.EMPTY_OBSERVATION)
        check(result.source=="MID 144" && result.details.any{"MID 136" in it})
        check(result.rawHex==null && result.rawCapture==null && result.details.none{"PRIVATE" in it})
        check(result.details.any{"AC" in it && "X1" in it})
        val bad=frame.copyOf().also{it[2]=0}
        check(TruckJ1587.decode(bad) is LegacyTruckCapture.Invalid)
        check(TruckJ1587.decode(checked(listOf(144,243,data.size-1)+data)) is LegacyTruckCapture.Unsupported)
        check(TruckJ1587.decode(checked(listOf(144,243,data.size,1)+data.drop(1))) is LegacyTruckCapture.Invalid)
        check(TruckJ1587.decode(checked(listOf(144,194,0))) is LegacyTruckCapture.Table)
    }

    @Test fun componentTransferMustStayOnTheSameMidAndPid() {
        val data=listOf(136)+"AC   *MODEL-10*PRIVATE".map{it.code}
        val first=checked(listOf(144,192,17,243,16,data.size)+data.take(14))
        fun last(mid:Int,pid:Int)=checked(listOf(mid,192,data.size-12,pid,17)+data.drop(14))
        val ok=last(144,243)
        val input="PID192:\n"+first.hex()+"\n"+ok.hex()
        val result=TruckOfflineReview.decode(TruckOfflineProtocol.J1587,input)
        check(result.identificationOnly && result.details.any{"MODEL-10" in it})
        check(result.rawCapture==null && result.details.none{"PRIVATE" in it})
        for(bad in listOf(last(145,243),last(144,194),first,ok.copyOf().also{it[0]=0}))
            check(TruckJ1587.decodeSections(listOf(first,bad)) is LegacyTruckCapture.Invalid)
    }

    @Test fun historyOnlyAndIdentityOnlyDoNotBorrowDm1OrLeakOtherSources() {
        val line=CdpJ1939Route.CAN_6_14_500
        val report=CdpJ1939ReferenceSession.run({frame,_->
            when(val cmd=frame.decodeToString().trim()){
                "*607"->"1"
                line.initCommand->"2"
                "*608V00_FE_CA"->"00 00 FF 00 00 00 00"
                "*608V00_FE_CB"->"2F 00 FF 6E 00 03 02"
                profile.request(64965)->wire(47,"SUS42*PRIVATE*SITE*ECAS*TEST*")+"&"+wire(80,"PB1***PARK*TEST*")
                profile.request(65259)->wire(80,"TEST*PARK2*PRIVATE*UNIT*")
                profile.request(65242)->"#"
                profile.request(60928)->"#"
                else->error(cmd)
            }
        },activeDm1Only=true,route=line,includeStored=true,includeParameters=true,extra=profile)
        check(report.failure==null && report.closeConfirmed && report.identityBySource.isEmpty())
        val rows=identifiedNetworkRows(line,report,true,true)
        check(rows.size==3 && rows.count{it.listRead}==0)
        val history=rows.single{it.id.endsWith("/47")}
        check(!history.linkOnly && !history.complete && history.activeResult=="нет ответа" && history.storedResult=="1")
        check(history.networkSystem==TruckSystem.SUSPENSION && "SUS42" in history.ecuIdentity.orEmpty())
        val parking=rows.single{it.id.endsWith("/80")}
        check( parking.linkOnly && "PARK2" in parking.ecuIdentity.orEmpty() && "SUS42" !in parking.ecuIdentity.orEmpty())
        check(rows.none{"PRIVATE" in it.toString() || "SITE" in it.toString() || "UNIT" in it.toString()})
        check(rows.single{it.id.endsWith("/0")}.ecuIdentity==null)
        val summary=MiniFieldNetwork.ISUZU_F_B67.summary(rows,true)
        check("Тормоза / ABS · ответ не подтверждён" in summary && "Стояночный тормоз · SA 50" in summary)
        check(identifiedNetworkRows(route,report,true,true).none{it.linkOnly || it.ecuIdentity!=null})
        val plan=MiniDriverPlan.isuzuFNetwork()
        val saved=MiniFieldReadout.resultText(plan,checkNotNull(MiniFieldVisit.start(plan)),rows)
        check("Стояночный тормоз · SA 50" in saved && "Управление подвеской №1 · SA 2F" in saved)
        check("PARK2" !in saved && "SUS42" !in saved && "пусты" !in saved)
    }
}
