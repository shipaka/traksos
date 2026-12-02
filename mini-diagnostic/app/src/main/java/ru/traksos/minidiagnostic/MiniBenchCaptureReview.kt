package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream

// Dedicated ephemeral output: deliberately not AutocomRecordedResult, no hints,
// vehicle identity, history record, upload or gap-queue conversion.
internal data class MiniBenchCaptureSection(val title:String,val lines:List<String>)
internal data class MiniBenchCaptureReport(val sections:List<MiniBenchCaptureSection>)

// Internal staging only. Caller must authenticate each packet first.
// Do not expose partial results; parse only after the final heartbeat.
internal class MiniBenchCaptureReview {
    private var can:ByteArray?=null
    private var kline:ByteArray?=null
    fun clear(){can?.fill(0);kline?.fill(0);can=null;kline=null}
    fun record(kind:MiniCaptureKind,packet:ByteArray):Boolean {
        val expected=when(kind){
            MiniCaptureKind.CAN->MiniBleWindow.sampleBytes()
            MiniCaptureKind.KLINE->MiniBleKline.sampleBytes()
        }
        if(packet.size!=MiniAuthenticatedCapture.HEADER+expected.size+MiniAuthenticatedCapture.TAG||
            (kind==MiniCaptureKind.CAN&&(can!=null||kline!=null))||
            (kind==MiniCaptureKind.KLINE&&(can==null||kline!=null))){
            clear();return false
        }
        val raw=packet.copyOfRange(MiniAuthenticatedCapture.HEADER,MiniAuthenticatedCapture.HEADER+expected.size)
        if(!raw.contentEquals(expected)){raw.fill(0);clear();return false}
        when(kind){MiniCaptureKind.CAN->can=raw;MiniCaptureKind.KLINE->kline=raw}
        return true
    }
    fun finish():MiniBenchCaptureReport? {
        try{
            val canRaw=can?:return null
            val klineRaw=kline?:return null
            val text=MiniCaptureBinary.read(ByteArrayInputStream(canRaw))?:return null
            val canResult=MiniCaptureWindow.review(text,"",true)
            if(canResult.outcome!=AutocomRecordedOutcome.DECODED)return null
            // The KL envelope was checked against the exact authenticated sample
            // before staging; parse its received text, not a local replacement.
            val klineText=klineRaw.copyOfRange(6,klineRaw.size-2).toString(Charsets.US_ASCII)
            val klineResult=MiniKlinePassive.review(klineText)
            if(klineResult.outcome!=AutocomRecordedOutcome.PARTIAL)return null
            return MiniBenchCaptureReport(listOf(
                MiniBenchCaptureSection("CAN / J1939 — тестовые данные",canResult.details.drop(1).toList()),
                MiniBenchCaptureSection("K-line / KWP — тестовые данные",klineResult.details.toList())
            ))
        }finally{clear()}
    }
}
