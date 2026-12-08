package ru.traksos.minidiagnostic

// Conservative bridge between the stock VCI value stream and the KWP frame
// layer. The caller must independently associate this stream with a single
// recorded transaction. Never sends commands or establishes a physical route.
internal enum class CdpKlineFrameReviewState {
    MATCHED_READ, ECU_NEGATIVE, PENDING, NO_RESPONSE, AMBIGUOUS_TIMEOUT,
    INVALID_VCI_REPLY, INVALID_REQUEST, INVALID_FRAME, WRONG_ADDRESS, WRONG_SERVICE
}
internal data class CdpKlineFrameReviewResult(val state: CdpKlineFrameReviewState,
    val payload: List<Int> = emptyList())
internal object Cdp3201KlineFrameReview {
    fun review(request: ByteArray, rawReply: String?,
        format: CdpKlineValueFormat, profile: KwpReadProfile): CdpKlineFrameReviewResult {
        fun result(s:CdpKlineFrameReviewState,p:List<Int> = emptyList()) =
            CdpKlineFrameReviewResult(s,p)
        val tx = KwpFrameDecoder.decode(request) as? KwpFrameResult.Frame
        if(tx == null || !KwpResponseAddress.matches(tx,profile.ecu,profile.tester) ||
            tx.payload != profile.dtcRequest) return result(CdpKlineFrameReviewState.INVALID_REQUEST)
        val values = when(val r=Cdp3201KlineReadReply.parse(rawReply,format)) {
            CdpKlineReadReply.Missing -> return result(CdpKlineFrameReviewState.NO_RESPONSE)
            CdpKlineReadReply.Invalid -> return result(CdpKlineFrameReviewState.INVALID_VCI_REPLY)
            is CdpKlineReadReply.Values -> r
        }
        // FF may be a timeout placeholder. The adapter stream does not
        // distinguish a received FF from a generated FF; fail closed.
        if(values.possiblyContainsTimeout) return result(CdpKlineFrameReviewState.AMBIGUOUS_TIMEOUT)
        if(values.values.any{it !in 0..255}) return result(CdpKlineFrameReviewState.INVALID_VCI_REPLY)
        val rx=KwpFrameDecoder.decode(values.values.map{it.toByte()}.toByteArray()) as? KwpFrameResult.Frame
            ?: return result(CdpKlineFrameReviewState.INVALID_FRAME)
        if(!KwpResponseAddress.matches(rx,profile.tester,profile.ecu))
            return result(CdpKlineFrameReviewState.WRONG_ADDRESS)
        val p=rx.payload
        val sid=tx.payload.first()
        if(p.size==3 && p[0]==0x7F && p[1]==sid)
            return result(if(p[2]==0x78) CdpKlineFrameReviewState.PENDING else CdpKlineFrameReviewState.ECU_NEGATIVE,p)
        if(p.size>=2 && p[0]==sid+0x40) return result(CdpKlineFrameReviewState.MATCHED_READ,p)
        return result(CdpKlineFrameReviewState.WRONG_SERVICE)
    }
}
