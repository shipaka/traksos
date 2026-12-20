package ru.traksos.minidiagnostic

import org.junit.Test

class ExtendedNetworkTest {
    private val plan=ExtraSnapshot.EXTENDED
    private val route=CdpJ1939Route.CAN_6_14_250
    private fun runPlan(limit:Int):CdpJ1939ReferenceReport {
        var remaining=limit
        return CdpJ1939ReferenceSession.run({bytes,_ ->
            when(val cmd=String(bytes).trim()){
                "*607" -> "1"
                route.initCommand -> "2"
                "*608V00_FE_CA" -> "0B 00 FF 00 00 00 00"
                plan.request(65112) -> "0B 20 20 20 20 20 20 20 20"
                else -> if(plan.permits(cmd)) "#" else error(cmd)
            }
        },activeDm1Only=true,includeParameters=true,extra=plan,roomForFullRead={remaining-- > 0})
    }
    @Test fun oneSweepIncludesOnlyFixedGroups(){
        check(plan.keys.size==66 && plan.keys.distinct()==plan.keys)
        check(plan.keys.take(27)==ExtraSnapshot.FULL.keys)
        check(plan.keys.none { it in ExtraSnapshot.SCANIA.keys || it in ExtraSnapshot.IDENTITY.keys })
        val r=runPlan(66)
        check(r.failure==null && r.closeConfirmed)
        check(r.steps.map{it.command}.filter(plan::permits)==plan.keys.map(plan::request))
        check(r.fullSummary.any{it.contains("SA 0x0B · PGN с показаниями · 65112")})
    }
    @Test fun limitedJournalStopsBeforeNextPgn(){
        val r=runPlan(28)
        check(r.failure!=null && r.closeConfirmed)
        check(r.steps.count{plan.permits(it.command)}==28)
        check(r.fullSummary.any{it.contains("28 из 66")})
        check(r.fullSummary.any{it.contains("Не запрашивались")})
    }
}