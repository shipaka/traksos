package ru.traksos.minidiagnostic

import org.junit.Test

class FullJ1939SnapshotTest {
    private val full=ExtraSnapshot.FULL
    private val dm1="00 00 FF 00 00 00 00&0B 00 FF 6E 00 03 02"
    private val rpm="00 FF FF FF 00 19 FF FF FF"
    private val brake="0B FF FF 64 7D FF FF FF FF"

    private fun read(route:CdpJ1939Route, first:String=dm1,stored:Boolean=false,
                     answer:(Int)->String?):CdpJ1939ReferenceReport {
        val byCommand=full.keys.associateBy(full::request)
        return CdpJ1939ReferenceSession.run({bytes,_ ->
            val cmd=String(bytes).trim()
            when(cmd) {
                "*607" -> "1"
                route.initCommand -> "2"
                "*608V00_FE_CA" -> first
                "*608V00_FE_CB" -> "#"
                else -> answer(byCommand.getValue(cmd))
            }
        },activeDm1Only=true,route=route,includeParameters=true,includeStored=stored,extra=full)
    }

    @Test fun exactStandardPlanAndPerSourceReadings() {
        val expected=listOf(61444,65262,65263,65271,61442,61445,65272,65198,61441,
            65248,65265,65266,65257,65276,65243,65130,61443,65270,64976,65110,
            64891,64946,64830,61454,61455,65253,65269)
        check(full.shortProfile && full.keys==expected)
        check(ExtraSnapshot.SCANIA.keys.none { full.permits(ExtraSnapshot.SCANIA.request(it)) })
        for(route in CdpJ1939Route.entries) for(stored in listOf(false,true)) {
            val r=read(route,stored=stored) {
                when(it) {
                    61444 -> rpm
                    65198 -> brake
                    65271 -> "00 FF FF FF FF FF FF FF FF"
                    61445 -> "03 00 00 00 00 00 00 00 00"
                    else -> "#"
                }
            }
            check(r.failure==null && r.closeConfirmed && r.parameters.isEmpty())
            check(r.steps.map{it.command}==listOf("*607",route.initCommand,"*608V00_FE_CA")+
                (if(stored) listOf("*608V00_FE_CB") else emptyList())+expected.map(full::request)+"*607")
            check(r.fullSummary.first().contains("27 из 27") && r.fullSummary.first().endsWith("показаниями 2"))
            check(r.fullSummary.any { it.startsWith("Только недоступные") && it.endsWith("65271") })
            check(r.fullSummary.any { it.startsWith("SA 0x0B") && it.endsWith("значений 2") })
            check(r.additional.any { "SA 00 · SPN 190" in it && "800 об/мин" in it })
            check(r.additional.any { "SA 0B" in it && "8 бар" in it })
            check(r.additional.none { "SA 03 · SPN" in it })
        }
    }

    @Test fun lateBadSegmentCannotAddReadingsOrContinue() {
        for(bad in listOf(null,"!",brake+"&0B 00 00 00 00 00 00 00 00",brake+"&FF")) {
            val r=read(CdpJ1939Route.CAN_6_14_250) { if(it==61444) rpm else bad }
            check(r.failure!=null && r.closeConfirmed && r.steps.size==6)
            check(r.fullSummary.any{ "Ответ не подтверждён" in it && it.endsWith("65262") })
            check(r.fullSummary.any{ "Не запрашивались" in it && "65263" in it })
            check(r.fullSummary.any{ it.startsWith("SA 0x0B") && it.endsWith("значений 0") })
            check(r.additional.any{ "800 об/мин" in it })
        }
    }

    @Test fun noProbeOnBadDm1AndEveryFieldAccountedFor() {
        for(first in listOf("#","00 00 FF","!")) {
            val r=read(CdpJ1939Route.CAN_6_14_500,first,true){error("extra")}
            check(r.steps.size==4 && r.closeConfirmed && r.fullSummary.isEmpty())
        }
        val r=read(CdpJ1939Route.CAN_3_11_250) { "00 FF FF FF FF FF FF FF FF" }
        check(r.failure==null && r.fullSummary.first().endsWith("показаниями 0"))
        val expected=MiniJ1939Parameters.signals.count { it.pgn in full.keys }+1
        check(r.additional.count { " · SPN " in it }==expected)
        check(r.additional.all { it.length<=2042 })
    }

    @Test fun leaveRoomForCloseAndSummaryBeforeNextRequest() {
        var room=2
        val r=CdpJ1939ReferenceSession.run({b,_ ->
            when(String(b).trim()) {
                "*607" -> "1"
                "*65B_6E_250" -> "2"
                "*608V00_FE_CA" -> dm1
                else -> rpm
            }
        },activeDm1Only=true,includeParameters=true,extra=full,roomForFullRead={room-- > 0})
        check(r.failure=="FULL_JOURNAL_LIMIT" && r.closeConfirmed)
        check(r.steps.size==6 && r.steps.last().command=="*607")
        check(r.fullSummary.first().contains("2 из 27"))
    }

    @Test fun summarySurvivesExportWhenDetailsExceedJournalBudget() {
        for(count in listOf(1,64)){
            val dir=java.nio.file.Files.createTempDirectory("full-j1939").toFile()
            try {
                val journal=AutocomLocalJournal(dir)
                val session=journal.begin("j1939pilot",1000L){50000L}
                val route=CdpJ1939Route.CAN_11_12_500
                val ids=(0 until count).map { it.toString(16).padStart(2,'0') }
                val raw=ids.joinToString("&") { "$it FF FF FF 00 19 FF FF FF" }
                val r=read(route,ids.joinToString("&"){"$it 00 FF 00 00 00 00"}) {raw}
                val report=CdpJ1939BenchReport(AutocomDriverReport(emptyList(),emptyList(),null,false),r,null)
                val saved=FullJ1939Snapshot.save(session,CdpJ1939ScanEntry(route,report))
                check(saved==(count==1))
                check(journal.end(session,"SPP_CONNECTED"))
                val out=java.io.ByteArrayOutputStream()
                AutocomLocalJournal(dir).exportTo(out)
                val body=out.toString("UTF-8")
                check("27 из 27" in body && " END SPP_CONNECTED" in body && route.label in body)
                check(("SPN 190" in body)==saved)
                check(("STATUS=SKIPPED_LIMIT" in body)==!saved)
            } finally {dir.deleteRecursively()}
        }
    }

    @Test fun bluetoothDriverHandlesFragmentedFramesAndStopsBeforeOverspending() {
        for(route in CdpJ1939Route.entries) for(limit in listOf(3,27)) {
            val sent=mutableListOf<String>()
            val rx=ArrayDeque<Byte>()
            var clock=0L
            var budget=limit
            val port=object:AutocomMetadataPort {
                override fun connected()=true
                override fun available()=rx.size
                override fun receive(maxBytes:Int)=ByteArray(minOf(2,maxBytes,rx.size)){rx.removeFirst()}
                override fun send(bytes:ByteArray) {
                    val cmd=bytes.toString(Charsets.US_ASCII).removeSuffix("\r")
                    sent.add(cmd)
                    val reply=when(cmd) {
                        "*20A" -> "CDP+"
                        "*201" -> "3201"
                        "*607" -> "1"
                        route.initCommand -> "2"
                        "*608V00_FE_CA" -> dm1
                        "*608V00_FE_CB" -> "#"
                        "*608V00_F0_04" -> rpm
                        "*608V00_FE_AE" -> brake
                        else -> "#"
                    }
                    ("*"+reply+"\r").toByteArray().forEach { rx.add(it) }
                }
            }
            val events=mutableListOf<CdpEmissionRead>()
            val report=CdpJ1939BenchDriver.run(port,{clock},{clock+=it},{true},true,route,
                includeStored=true,includeParameters=true,roomForSample={budget-- > 0},extra=full,
                onDtc={read,_->events.add(read)})
            val r=checkNotNull(report.reference)
            check(r.closeConfirmed && report.transportFailure==null)
            check(r.failure==(if(limit==3) "FULL_JOURNAL_LIMIT" else null))
            check(events==listOf(CdpEmissionRead.DM1,CdpEmissionRead.DM2))
            check(sent==listOf("*20A","*201","*607",route.initCommand,"*608V00_FE_CA","*608V00_FE_CB")+
                full.keys.take(limit).map(full::request)+"*607")
            check(r.additional.any { "800 об/мин" in it })
            check(r.additional.any { "8 бар" in it }==(limit==27))
        }
    }
}
