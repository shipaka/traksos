package ru.traksos.minidiagnostic

import org.junit.Test

class TruckProtocolEvidenceTest {
    private val mixed="(5.000) can0 7E8#075902FF12345601\n(5.020) can0 18FECA03#00FF9D000301FFFF"
    private val start="0 18DAF110 10 0B 59 42 33 FF E0 04"
    private val end="10 18DAF110 21 80 12 34 56 01"
    private fun inspect(raw:String)=MiniCaptureInspection.inspect(VehicleKind.TRUCK,AutocomRecordedRoute.TRUCK_PORT,raw)
    @Test fun mixedCaptureHasTwoIndependentReaders(){
        val r=inspect(mixed)
        check(r.valid && r.responseIds==listOf("7E8"))
        check(r.candidates==listOf(AutocomRecordedFormat.J1939_CAPTURE,AutocomRecordedFormat.UDS_ISOTP))
        val dm=TruckProtocolEvidence.reviewText(r.candidates.first(),mixed,"")
        check(dm.outcome==AutocomRecordedOutcome.DECODED && dm.details.any{it.contains("SPN 157")})
        val iso=TruckProtocolEvidence.reviewText(r.candidates.last(),mixed,"7E8")
        check(iso.outcome==AutocomRecordedOutcome.DECODED && iso.details.any{it.contains("123456")})
        check(TruckCandumpImport.normalize(mixed).skippedStandard==1)
    }
    @Test fun wwhOnlyAfterReassemblyOnSameId(){
        val r=inspect("$start\n$end")
        check(r.responseIds==listOf("18DAF110") && r.details.any{it.contains("WWH-OBD")})
        for(last in listOf("",end.replace("21 ","22 "),end.replace("F110","F111"),end.replace("10 ","1000 "))){
            check(inspect("$start\n$last").candidates.isEmpty())
        }
    }
    @Test fun noInferenceFromAddressAloneOrFromAnUnrelatedFrame(){
        for(row in listOf("1 7E8 03 7F 19 31","1 7E8 03 59 02","1 7E8 02 59 42",
            "1 000007E8 03 59 02 FF","1 18DA10F1 03 59 02 FF","1 18FECA03 00 FF FF FF FF FF FF FF")){
            check(inspect(row).candidates.isEmpty())
        }
    }
    @Test fun standardOnlyAndMultipleSources(){
        val input="(0.01) can1 7E8#035902FF\n(0.02) can1 7EA#075902FF12345608"
        val r=inspect(input)
        check(r.responseIds==listOf("7E8","7EA") && r.candidates.single()==AutocomRecordedFormat.UDS_ISOTP)
        check(TruckProtocolEvidence.reviewText(r.candidates.single(),input,"7E8").outcome==AutocomRecordedOutcome.DECODED)
        check(TruckProtocolEvidence.reviewText(AutocomRecordedFormat.J1939_CAPTURE,input,"").outcome==AutocomRecordedOutcome.REJECTED)
    }
    @Test fun corruptOrMixedBusesCannotRecommendAProtocol(){
        for(raw in listOf(mixed.replace("can0 18","can1 18"),mixed.replace("5.020","4.999"),mixed.replace("7E8#","7E8##1"),
            "0 800 03 59 02 FF","0 7E8 03 59 02 FF\n0 123 ZZ","5902FF","$end\n$start")){
            check(!inspect(raw).valid)
        }
        check(!MiniCaptureInspection.inspect(VehicleKind.TRAILER,AutocomRecordedRoute.TRAILER_FRONT,mixed).valid)
    }
    @Test fun checkedWindowRejectsDeclaredLossOrBadCrc(){
        val packet=MiniCanEnvelope.encode(MiniCanRecord(1,0,0x7E9,false,listOf(3,89,2,255)))
            .joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
        val raw="TCWINDOW1 1 0 0 0\n$packet"
        check(inspect(raw).responseIds==listOf("7E9"))
        check(!inspect(raw.replace("1 0 0 0","1 0 1 0")).valid)
        check(!inspect(raw.replaceFirst("5443","5444")).valid)
    }
}
