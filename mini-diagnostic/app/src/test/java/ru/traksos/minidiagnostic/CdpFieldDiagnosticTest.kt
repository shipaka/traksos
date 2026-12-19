package ru.traksos.minidiagnostic

import org.junit.Test

class CdpFieldDiagnosticTest {
    private val route = CdpJ1939Route.CAN_6_14_250
    private val identity = AutocomDriverReport(emptyList(),emptyList(),null,false)
    private fun report(init: String?, dm1: CdpJ1939Reply? = null,
        readAttempted: Boolean = false, close: Boolean = true, transport: String? = null): CdpJ1939BenchReport {
        val steps = mutableListOf(CdpJ1939ReferenceStep("*607","1"),
            CdpJ1939ReferenceStep(route.initCommand,init))
        if (readAttempted) steps.add(CdpJ1939ReferenceStep(CdpJ1939Envelope.request(CdpEmissionRead.DM1),null))
        if (close) steps.add(CdpJ1939ReferenceStep("*607","1"))
        return CdpJ1939BenchReport(identity,CdpJ1939ReferenceReport(steps,
            if(dm1==null) emptyMap() else mapOf(CdpEmissionRead.DM1 to dm1),
            if(init=="2") null else "INIT_UNCONFIRMED",close),transport)
    }
    @Test fun v7ExactNegativeIsNotBluetoothTimeoutOrEmptyDtc() {
        val r=report("!")
        val o=CdpFieldDiagnostic.classify(r,route)
        check(o.stage==CdpFieldStage.INIT_REJECTED && o.closeAcknowledged && o.ecuCount==0)
        check(CdpFieldDiagnostic.allRejected(CdpJ1939ScanReport(listOf(CdpJ1939ScanEntry(route,r)),true)))
        check(!CdpFieldDiagnostic.allRejected(CdpJ1939ScanReport(listOf(CdpJ1939ScanEntry(route,r)),false)))
    }
    @Test fun differentStagesNeverCollapsed() {
        fun stage(r:CdpJ1939BenchReport)=CdpFieldDiagnostic.classify(r,route).stage
        check(stage(report(null))==CdpFieldStage.INIT_NO_REPLY)
        check(stage(report("!bad"))==CdpFieldStage.INIT_UNKNOWN_REPLY)
        check(stage(report("2"))==CdpFieldStage.READ_NOT_ATTEMPTED)
        check(stage(report("2",readAttempted=true))==CdpFieldStage.READ_NO_REPLY)
        check(stage(report("2",CdpJ1939Reply.NoData))==CdpFieldStage.READ_NO_DATA)
        check(stage(report("2",CdpJ1939Reply.Invalid))==CdpFieldStage.READ_INVALID)
        val data=CdpJ1939Reply.Data(listOf(CdpJ1939EcuReply(0,emptyList(),emptyList(),0)),0)
        check(stage(report("2",data))==CdpFieldStage.DM1_PARTIAL)
    }
    @Test fun closeAndTransportAreIndependent() {
        val r=report("!",close=false,transport="RESPONSE_TIMEOUT")
        val o=CdpFieldDiagnostic.classify(r,route)
        check(o.stage==CdpFieldStage.INIT_REJECTED && !o.closeAcknowledged && o.transportFailure!=null)
        check(!CdpFieldDiagnostic.allRejected(CdpJ1939ScanReport(listOf(CdpJ1939ScanEntry(route,r)),true)))
    }
    @Test fun explicitZeroIsScopedToCompleteSourcesOnly() {
        fun classify(raw:String, close:Boolean=true) = CdpFieldDiagnostic.classify(
            report("2",CdpJ1939Envelope.parseLogical(raw),true,close),route)
        val zero = "00 00 FF 00 00 00 00 FF FF"
        val code = "03 00 FF 6E 00 03 02"
        check(classify(zero).stage == CdpFieldStage.DM1_ZERO_RECORD)
        check(classify(zero,false).stage == CdpFieldStage.DM1_PARTIAL)
        check(classify("!").stage == CdpFieldStage.READ_ADAPTER_ERROR)
        check(classify("#").stage == CdpFieldStage.READ_NO_DATA)
        for(raw in listOf("00 00 FF", "00 00 FF FF FF FF FF", "00 00 FF 6E 00 03 80",
            "00 40 FF 00 00 00 00", "$zero&#", "$code 00 00 00 00", "$code&00 00 FF")) {
            check(classify(raw).stage == CdpFieldStage.DM1_PARTIAL) { raw }
        }
        val both = classify("$zero&$code")
        check(both.stage == CdpFieldStage.DM1_CODES && both.ecuCount == 2 && both.codeCount == 1)
        check(both.event == "J1939_STAGE_DM1_CODES")
    }
}
