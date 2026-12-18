package ru.traksos.minidiagnostic

import ru.traksos.minidiagnostic.CdpActrosMp3RecordedReply.Profile

internal enum class MiniTraceReviewStatus {
    ADAPTER_EVIDENCE_MISSING, ADAPTER_ONLY, TRANSPORT_UNSUPPORTED, REJECTED_TRACE,
    ECU_REPLY_NOT_ESTABLISHED, ADAPTER_ACK, IDENTIFIER_ECHO, DTC_LIST
}

internal data class MiniTraceReviewResult(
    val adapterModel:String?,val adapterFirmware:String?,val status:MiniTraceReviewStatus,
    val codes:List<String> = emptyList()
)

internal object MiniOfflineTraceReview {
    // All values here come from entered *recordings*. This object never checks
    // current permissions or opens sockets; live stages come from the connection report.
    fun review(source:AutocomOfflineTransport, modelPair:String, firmwarePair:String,
               module:Profile, diagnosticPair:String):MiniTraceReviewResult {
        val model=CdpActrosMp3RecordedReply.parsePair(modelPair)
        val fw=CdpActrosMp3RecordedReply.parsePair(firmwarePair)
        val modelValue=model?.takeIf{it.request=="*20A" && it.reply=="*CDP+"}
        val fwValue=fw?.takeIf{it.request=="*201" && it.reply.matches(Regex("\\*[0-9]{4}"))}
        if(modelValue==null || fwValue==null || modelValue.replyFrame>=fwValue.requestFrame){
            return MiniTraceReviewResult(null,null,MiniTraceReviewStatus.ADAPTER_EVIDENCE_MISSING)
        }
        val modelLabel=modelValue.reply.drop(1)
        val firmware=fwValue.reply.drop(1)
        fun result(stage:MiniTraceReviewStatus, codes:List<String> = emptyList()) =
            MiniTraceReviewResult(modelLabel,firmware,stage,codes)
        if(diagnosticPair.isBlank()) return result(MiniTraceReviewStatus.ADAPTER_ONLY)
        if(source!=AutocomOfflineTransport.USB_EXPORT || firmware!="3201"){
            return result(MiniTraceReviewStatus.TRANSPORT_UNSUPPORTED)
        }
        val diagnostic=CdpActrosMp3RecordedReply.parsePair(diagnosticPair)
            ?: return result(MiniTraceReviewStatus.REJECTED_TRACE)
        if(fwValue.replyFrame>=diagnostic.requestFrame)return result(MiniTraceReviewStatus.REJECTED_TRACE)
        if(diagnostic.reply=="*!")return result(MiniTraceReviewStatus.ECU_REPLY_NOT_ESTABLISHED)

        val context=CdpActrosMp3RecordedEvidence.Context(
            "MERCEDES_ACTROS_MP3",2013,CdpActrosMp3RecordedEvidence.Source.USB_CAPTURE,
            modelLabel,firmware
        )
        return when(CdpActrosMp3RecordedEvidence.inspect(context,module,diagnosticPair)?.stage){
            CdpActrosMp3RecordedEvidence.Stage.ADAPTER_SESSION_ACK -> result(MiniTraceReviewStatus.ADAPTER_ACK)
            CdpActrosMp3RecordedEvidence.Stage.IDENTIFIER_ECHO -> result(MiniTraceReviewStatus.IDENTIFIER_ECHO)
            CdpActrosMp3RecordedEvidence.Stage.DTC_LIST -> {
                val dtc=CdpActrosMp3RecordedReply.parse(diagnosticPair)
                    ?: return result(MiniTraceReviewStatus.REJECTED_TRACE)
                result(MiniTraceReviewStatus.DTC_LIST,dtc.codes)
            }
            null -> result(MiniTraceReviewStatus.REJECTED_TRACE)
        }
    }
}
