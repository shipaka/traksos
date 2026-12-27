package ru.traksos.minidiagnostic

import org.junit.Test

/** Synthetic transport regressions; these are not vehicle or CDP captures. */
class CdpJ1939DiagnosticInfoSessionTest {
    private val profiles=listOf(ExtraSnapshot.CALIBRATION,ExtraSnapshot.READINESS)
    private val calibrationId="TEST-CAL-01"
    private val calibration=listOf(0x78,0x56,0x34,0x12)+
        calibrationId.map{it.code}+List(16-calibrationId.length){0}
    private fun payload(pgn:Int)=when(pgn){
        54016->calibration
        65230->listOf(2,1,20,0x17,0xE0,0x1E,0x20,0x08)
        49408->listOf(12,0,0x2C,1,34,0,0x90,1)
        64952->listOf(120,0,3,0x17,0xE0,0x1E,0x20,0x08)
        else->error("Not a diagnostic information PGN")
    }
    private fun logical(pgn:Int,sa:Int=3)=
        (listOf(sa)+payload(pgn)).joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
    private fun replies(profile:ExtraSnapshot)=profile.keys.associate{pgn->profile.request(pgn) to "*${logical(pgn)}\r"}+
        ("*608V00_FE_CA" to "*03 00 FF 00 00 00 00\r")

    private class Port(private val replies:Map<String,String?>):AutocomMetadataPort {
        var time=0L
        var active=true
        var receiveHook:(String)->Unit={}
        val sent=mutableListOf<String>()
        private val rx=ArrayDeque<Byte>()
        override fun connected()=active
        override fun available()=rx.size
        override fun send(bytes:ByteArray){
            check(rx.isEmpty())
            val cmd=bytes.decodeToString().removeSuffix("\r")
            check(cmd+"\r"==bytes.decodeToString())
            sent.add(cmd)
            val reply=when(cmd){
                "*20A"->"*CDP+\r"
                "*201"->"*3201\r"
                "*607"->if(sent.count{it==cmd}==1)"*1\r" else replies["CLOSE"] ?: "*1\r"
                "*65B_6E_250"->replies[cmd] ?: "*2\r"
                else->replies[cmd]
            }
            reply?.toByteArray(Charsets.US_ASCII)?.forEach(rx::addLast)
        }
        // Fragment at three bytes, including splitting a calibration identifier.
        override fun receive(maxBytes:Int)=ByteArray(minOf(maxBytes,rx.size,3)){rx.removeFirst()}.also{
            receiveHook(sent.last())
        }
        fun run(profile:ExtraSnapshot)=CdpJ1939BenchDriver.run(this,{time},{time+=it},{active},
            activeDm1Only=true,includeParameters=true,extra=profile)
    }

    @Test fun onlyExplicitProfilesPermitNewRequests(){
        check(ExtraSnapshot.CALIBRATION.keys==listOf(54016))
        check(ExtraSnapshot.READINESS.keys==listOf(65230,49408,64952))
        check(ExtraSnapshot.CALIBRATION.request(54016)=="*608V00_D3_00")
        check(ExtraSnapshot.READINESS.request(65230)=="*608V00_FE_CE")
        check(ExtraSnapshot.READINESS.request(49408)=="*608V00_C1_00")
        check(ExtraSnapshot.READINESS.request(64952)=="*608V00_FD_B8")
        for(profile in profiles){
            check(profile.shortProfile && !profile.sweep && !profile.requiresEngineSource)
            for(pgn in profile.keys){
            val cmd=profile.request(pgn)
            check(CdpJ1939Envelope.wire(cmd)==null)
            check(CdpJ1939Envelope.wire(cmd,extra=profile)==null)
            check(CdpJ1939Envelope.wire(cmd,includeParameters=true)==null)
            check(CdpJ1939Envelope.wire(cmd,includeParameters=true,extra=profile)!=null)
            check(CdpJ1939Envelope.wire(cmd,includeParameters=true,extra=profiles.first{it!=profile})==null)
            }
            for(base in CdpJ1939ParameterRead.entries)
                check(CdpJ1939Envelope.wire(base.command,includeParameters=true,extra=profile)==null)
            for(emission in CdpEmissionRead.entries.filter{it!=CdpEmissionRead.DM1 && it!=CdpEmissionRead.DM2})
                check(CdpJ1939Envelope.wire(CdpJ1939Envelope.request(emission),includeParameters=true,extra=profile)==null)
            check(CdpJ1939Envelope.wire(CdpJ1939Envelope.request(CdpEmissionRead.DM2),includeParameters=true,extra=profile)==null)
            check(CdpJ1939Envelope.wire(CdpJ1939Envelope.request(CdpEmissionRead.DM2),includeStored=true,
                includeParameters=true,extra=profile)!=null)
        }
        check(ExtraSnapshot.FULL.keys.size==27 && ExtraSnapshot.EXTENDED.keys.size==66)
        check((ExtraSnapshot.FULL.keys+ExtraSnapshot.EXTENDED.keys+ExtraSnapshot.IDENTITY.keys)
            .none{it in setOf(54016,65230,49408,64952,64950)})
        check(ExtraSnapshot.entries.none{64950 in it.keys}) // DM24 needs a separately validated addressed path.
        for(cmd in listOf("*608V00_FE_CC","*608V00_FE_D3","*608V00_DF_00","*608V00_FD_B6"))
            for(profile in profiles)check(CdpJ1939Envelope.wire(cmd,includeParameters=true,extra=profile)==null)
    }

    @Test fun fragmentedWireReadsExactlyTheSelectedGroupAfterDm1(){
        for(profile in profiles){
            val p=Port(replies(profile))
            val r=p.run(profile)
            check(r.transportFailure==null)
            val ref=checkNotNull(r.reference)
            check(ref.failure==null && ref.closeConfirmed && ref.parameters.isEmpty() && ref.series.isEmpty())
            check(p.sent==listOf("*20A","*201","*607","*65B_6E_250","*608V00_FE_CA")+
                profile.keys.map(profile::request)+"*607")
            check(ref.additional.any{"SA 03" in it})
            if(profile==ExtraSnapshot.CALIBRATION)check(ref.additional.any{"TEST-CAL-01" in it && "12345678" in it})
            check(ref.results.keys==setOf(CdpEmissionRead.DM1))
        }
    }

    @Test fun decimalWireUsesTheSameUnambiguousNormalization(){
        for(profile in profiles){
            val decimal=profile.keys.associate{pgn->
                profile.request(pgn) to "*"+(listOf(3)+payload(pgn)).joinToString(" ")+"\r"
            }
            val p=Port(decimal+("*608V00_FE_CA" to "*3 0 255 0 0 0 0\r"))
            val r=p.run(profile)
            val ref=checkNotNull(r.reference)
            check(r.transportFailure==null && ref.failure==null)
            for(pgn in profile.keys){
                val step=ref.steps.single{it.command==profile.request(pgn)}
                check(step.logicalReply==logical(pgn))
            }
            check(ref.additional.any{"SA 03" in it})
        }
    }

    @Test fun noAdditionalReadAfterAbsentIncompleteOrInvalidDm1(){
        for(profile in profiles)for(dm1 in listOf("*#\r","*03 00 FF\r","*!\r","*03 00 FF 00 00 00 00&#\r")){
            val p=Port(mapOf("*608V00_FE_CA" to dm1))
            val r=p.run(profile)
            check(p.sent.none(profile::permits))
            check(r.reference?.additional.isNullOrEmpty())
            check(p.sent.last()=="*607")
        }
    }

    @Test fun rejectedInitializationDoesNotReachAnyDiagnosticRequest(){
        for(profile in profiles){
            val p=Port(mapOf("*65B_6E_250" to "*!\r"))
            val r=p.run(profile)
            check(r.reference?.failure=="INIT_UNCONFIRMED" && r.reference.closeConfirmed)
            check(p.sent.none{it.startsWith("*608")})
        }
    }

    @Test fun malformedExtraClosesWithoutRetryAndIsNotAnEmptyResult(){
        for(profile in profiles)for(extra in listOf("*!\r","*FF\r","*03 01 02\r")){
            val cmd=profile.request(profile.keys.first())
            val p=Port(mapOf("*608V00_FE_CA" to "*03 00 FF 00 00 00 00\r",cmd to extra))
            val r=p.run(profile)
            check(r.reference?.failure=="EXTRA_INVALID" && r.reference.closeConfirmed)
            check(p.sent.count{it==cmd}==1 && p.sent.last()=="*607")
            check(r.reference.additional.none{"TEST-CAL" in it})
        }
    }

    @Test fun missingExtraIsNotAClaimThatTheEcuDoesNotSupportIt(){
        for(profile in profiles){
            val p=Port(profile.keys.associate{profile.request(it) to "*#\r"}+
                ("*608V00_FE_CA" to "*03 00 FF 00 00 00 00\r"))
            val r=p.run(profile)
            val ref=checkNotNull(r.reference)
            check(ref.failure==null && ref.closeConfirmed)
            check(ref.additional.any{"без ответа" in it || "нет данных" in it})
            check(ref.additional.none{"не поддерживает" in it || "исправен" in it})
        }
    }

    @Test fun cancellationDuringDm1BlocksTheExtraAndFurtherWrites(){
        for(profile in profiles){
            val p=Port(mapOf("*608V00_FE_CA" to "*03 00 FF 00 00 00 00\r"))
            p.receiveHook={cmd->if(cmd=="*608V00_FE_CA")p.active=false}
            val r=p.run(profile)
            check(r.transportFailure=="CANCELLED_OR_DISCONNECTED")
            check(p.sent.last()=="*608V00_FE_CA" && p.sent.none(profile::permits))
            check(r.reference?.closeConfirmed==false)
        }
    }

    @Test fun acceptedInformationSurvivesUnconfirmedClose(){
        for(profile in profiles){
            val p=Port(replies(profile)+("CLOSE" to "*0\r"))
            val r=p.run(profile)
            check(r.reference?.failure=="CLOSE_UNCONFIRMED" && !r.reference.closeConfirmed)
            check(r.reference.additional.any{"SA 03" in it})
            for(pgn in profile.keys)check(p.sent.count{it==profile.request(pgn)}==1)
        }
    }

    @Test fun laterReadinessRefusalRetainsTheEarlierReadAndSkipsTheRest(){
        val profile=ExtraSnapshot.READINESS
        val p=Port(replies(profile)+(profile.request(49408) to "*!\r"))
        val r=p.run(profile)
        check(r.reference?.failure=="EXTRA_INVALID" && r.reference.closeConfirmed)
        check(r.reference.additional.any{"PGN 65230" in it && "SA 03" in it})
        check(p.sent.none{it==profile.request(64952)})
        check(p.sent.last()=="*607")
    }
}
