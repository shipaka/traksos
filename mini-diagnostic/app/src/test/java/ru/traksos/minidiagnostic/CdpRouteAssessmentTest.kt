package ru.traksos.minidiagnostic

import org.junit.Test

class CdpRouteAssessmentTest {
    private val a=CdpJ1939Route.CAN_6_14_500
    private val b=CdpJ1939Route.CAN_6_14_250
    private val c=CdpJ1939Route.CAN_11_12_250
    private val zero="00 00 FF 00 00 00 00 FF FF"
    private val code="00 00 FF 6E 00 03 02 FF FF"
    private fun report(route:CdpJ1939Route, raw:String, close:Boolean=true):CdpJ1939BenchReport {
        val identity=AutocomDriverReport(emptyList(),emptyList(),null,false)
        val rejected=raw=="!"
        val steps=mutableListOf(CdpJ1939ReferenceStep("*607","1"),
            CdpJ1939ReferenceStep(route.initCommand,if(rejected)"!" else "2"))
        if(!rejected)steps.add(CdpJ1939ReferenceStep(CdpJ1939Envelope.request(CdpEmissionRead.DM1),raw))
        if(close)steps.add(CdpJ1939ReferenceStep("*607","1"))
        val results=if(rejected)emptyMap() else mapOf(CdpEmissionRead.DM1 to CdpJ1939Envelope.parseLogical(raw))
        return CdpJ1939BenchReport(identity,CdpJ1939ReferenceReport(steps,results,
            if(rejected)"INIT_UNCONFIRMED" else null,close),null)
    }
    @Test fun zeroAndCodesBothSkipSecondSpeedWithoutSending(){
        for(raw in listOf(zero,code)){
            val sent=mutableListOf<CdpJ1939Route>()
            val scan=CdpJ1939AutoScan.adaptive(linkedSetOf(a,b,c),{true}){
                sent.add(it)
                report(it,if(it==a)raw else "#")
            }
            check(sent==listOf(a,c) && scan.skipped==listOf(b) && scan.complete)
            check(CdpRouteAssessment.from(scan).candidate==a)
        }
    }
    @Test fun rejectOrNoDataIsNotZero(){
        for(raw in listOf("#","!")){
            val scan=CdpJ1939AutoScan.adaptive(linkedSetOf(a,b),{true}){report(it,if(it==a)raw else code)}
            check(scan.complete && scan.entries.size==2 && CdpRouteAssessment.from(scan).candidate==b)
            val empty=CdpJ1939AutoScan.adaptive(setOf(a),{true}){report(it,raw)}
            check(CdpRouteAssessment.from(empty).candidate==null)
        }
    }
    @Test fun malformedPartialOrLostCloseStopsBeforeNextExchange(){
        for(raw in listOf("00 00 FF","00 00 FF FF FF FF FF","$code & #","FF","00 00 FF 06","$zero & $zero",code)){
            val scan=CdpJ1939AutoScan.adaptive(linkedSetOf(a,b,c),{true}){report(it,raw,raw!=code)}
            check(!scan.complete && scan.entries.size==1 && CdpRouteAssessment.from(scan).candidate==null)
        }
    }
    @Test fun equalSourceAddressesDoNotMergeAcrossPairs(){
        val scan=CdpJ1939AutoScan.adaptive(linkedSetOf(a,c,b),{true}){report(it,if(it==a)zero else code)}
        val result=CdpRouteAssessment.from(scan)
        check(scan.complete && result.full==mapOf(a to listOf(0),c to listOf(0)))
        check(result.candidate==null && result.summary().contains("Один адрес"))
    }
    @Test fun conflictingSpeedEvidenceIsNotARecommendation(){
        val scan=CdpJ1939AutoScan.run(setOf(a,b),{true}){report(it,code)}
        val result=CdpRouteAssessment.from(scan)
        check(result.candidate==null && result.conflictingPins==setOf("6/14"))
    }
    @Test fun cancellationSuppressesRecommendation(){
        var active=true
        val scan=CdpJ1939AutoScan.adaptive(setOf(a,c),{active}){active=false;report(it,code)}
        check(scan.entries.size==1 && !scan.complete && CdpRouteAssessment.from(scan).candidate==null)
    }
    @Test fun networkEvidenceStaysScopedToVariant(){
        check(cdpNetworkNote("SITRAK","C7H",2022)!!.contains("UDS"))
        check(!cdpNetworkNote("HOWO","TX",2022)!!.contains("500"))
        check(cdpNetworkNote("Isuzu","N series",2022)!!.contains("ISO CAN"))
        check(cdpNetworkNote("Isuzu","Giga",2022)==null)
        check(cdpNetworkNote("Volvo","VNL",2025)!!.contains("Ethernet"))
        check(cdpNetworkNote("Volvo","VNL",2024)==null)
        check(cdpNetworkNote("Volvo","FH",2025)==null)
        check(cdpNetworkNote(null,null,null)==null)
    }
}
