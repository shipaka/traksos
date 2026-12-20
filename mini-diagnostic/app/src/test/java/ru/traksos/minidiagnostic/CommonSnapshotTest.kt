package ru.traksos.minidiagnostic

import org.junit.Test

class CommonSnapshotTest {
    private val profile=ExtraSnapshot.COMMON

    @Test fun oneRoundPerConfirmedRoute(){
        check(profile.shortProfile)
        check(profile.keys==listOf(61444,65262,65263,65271))
        val queries=listOf("*608V00_F0_04","*608V00_FE_EE","*608V00_FE_EF","*608V00_FE_F7")
        for(route in CdpJ1939Route.entries){
            val sent=mutableListOf<String>()
            val r=CdpJ1939ReferenceSession.run({b,_ ->
                val cmd=String(b).trim()
                sent.add(cmd)
                when(cmd){
                    "*607"->"1"
                    route.initCommand->"2"
                    "*608V00_FE_CA"->"21 00 FF 00 00 00 00"
                    queries.first()->"21 70 7D 7D 00 19 FF FF FF"
                    queries.last()->"21 FF FF FF FF E0 01 D6 01"
                    else->"21 00 00 00 00 00 00 00 00"
                }
            },activeDm1Only=true,route=route,includeParameters=true,extra=profile)
            check(sent==listOf("*607",route.initCommand,"*608V00_FE_CA")+queries+"*607")
            check(r.failure==null && r.closeConfirmed && r.parameters.isEmpty())
            check(r.additional.count{" · SPN " in it}==19)
            check(r.additional.any{"SA 21 · SPN 190 ·" in it && "800 об/мин" in it})
            check(r.additional.any{"SPN 168 ·" in it && "24 В" in it})
            check(r.additional.any{"SPN 158 ·" in it && "23.5 В" in it.replace(',','.')})
            check(r.additional.any{"SPN 4154 ·" in it && "0.875 %" in it.replace(',','.')})
        }
    }

    @Test fun noRequestsWithoutData(){
        val sent=mutableListOf<String>()
        val r=CdpJ1939ReferenceSession.run({b,_ ->
            val cmd=String(b).trim()
            sent.add(cmd)
            when(cmd){"*607"->"1";"*65B_6E_250"->"2";"*608V00_FE_CA"->"#";else->error(cmd)}
        },activeDm1Only=true,includeParameters=true,extra=profile)
        check(r.closeConfirmed && sent.size==4 && r.additional.isEmpty())
        check(!profile.permits("*608V00_F0_09"))
        check(CdpJ1939Envelope.wire(profile.request(65271),extra=profile)==null)
    }

    @Test fun allSourcesStaySeparate(){
        val raw=(0..63).joinToString("&"){it.toString(16).padStart(2,'0')+" FF FF FF FF FF FF FF FF"}
        val rows=checkNotNull(profile.decode(61444,raw,(0..62).toSet()))
        check(rows.count{"SPN 190 ·" in it && "недоступно" in it}==63)
        check(rows.none{"SA 3f · SPN" in it})
        check(rows.count{"SPN 4154 ·" in it && "недоступно" in it}==63)
        check(profile.decode(65271,"21 00 FF",setOf(33))==null)
        val frame="21 00 00 00 00 00 00 00 00"
        check(profile.decode(65271,"$frame&$frame",setOf(33))==null)
    }

    @Test fun incompleteDm1StopsBeforeCommonSnapshot(){
        for(route in CdpJ1939Route.entries){
            val sent=mutableListOf<String>()
            val r=CdpJ1939ReferenceSession.run({b,_ ->
                val cmd=String(b).trim()
                sent.add(cmd)
                when(cmd){
                    "*607"->"1"
                    route.initCommand->"2"
                    "*608V00_FE_CA"->"21 00 FF"
                    else->error(cmd)
                }
            },activeDm1Only=true,route=route,includeStored=true,includeParameters=true,extra=profile)
            check(sent==listOf("*607",route.initCommand,"*608V00_FE_CA","*607"))
            check(r.failure=="DM1_INCOMPLETE" && r.closeConfirmed && r.additional.isEmpty())
        }
    }

    @Test fun all64SourcesSurviveJournalReopen(){
        val dir=java.nio.file.Files.createTempDirectory("common-snapshot").toFile()
        try {
            val journal=AutocomLocalJournal(dir)
            val session=journal.begin("j1939pilot",1000L){50000L}
            val sources=(0..63).toSet()
            val raw=sources.joinToString("&"){it.toString(16).padStart(2,'0')+" FF FF FF FF FF FF FF FF"}
            val rows=profile.keys.flatMap{checkNotNull(profile.decode(it,raw,sources))}.map{"EXTRA "+it}
            check(rows.size==1217)
            check(session.snapshot(rows,commonSnapshot=true))
            check(journal.end(session,"SPP_CONNECTED"))
            val out=java.io.ByteArrayOutputStream()
            AutocomLocalJournal(dir).exportTo(out)
            val lines=out.toString("UTF-8").lineSequence().toList()
            val marker=" EVENT J1939_SNAPSHOT_V1 "
            check(lines.filter{marker in it}.map{it.substringAfter(marker)}==rows)
            check(lines.count{" END SPP_CONNECTED" in it}==1)
        } finally {dir.deleteRecursively()}
    }
}
