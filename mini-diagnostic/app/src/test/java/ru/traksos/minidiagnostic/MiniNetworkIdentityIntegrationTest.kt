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
                else -> error(cmd)
            }
        },activeDm1Only=true,route=route,includeStored=true,includeParameters=true,extra=profile)
        check(commands==listOf("*607",route.initCommand,"*608V00_FE_CA","*608V00_FE_CB")+
            profile.keys.map(profile::request)+listOf("*607"))
        check(report.failure==null && report.closeConfirmed)
        check(report.identityBySource.keys==setOf(3,11))
        val rows=identifiedNetworkRows(route,report,true,true)
        check(rows.size==2 && rows.all{it.complete && it.codes.isEmpty()})
        val abs=checkNotNull(rows.single{it.id.endsWith("/11")}.ecuIdentity)
        val gear=checkNotNull(rows.single{it.id.endsWith("/3")}.ecuIdentity)
        check("SA 11 (0x0B)" in abs && "PGN 64965" in abs && "PGN 65242" in abs)
        check("SA 3 (0x03)" in gear && "PGN 65259" in gear && "PGN 65259" !in abs)
        check("X3" in abs && "ABS" in abs && "Полей ПО 1" in abs && "MODEL-3" !in abs)
        check("B7" in gear && "GEAR" in gear && "MODEL-3" in gear && "X3" !in gear)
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
        check(CdpJ1939Envelope.wire("*608V00_EE_00",includeParameters=true,extra=profile)==null)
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
}
