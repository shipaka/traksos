package ru.traksos.minidiagnostic

import org.junit.Test

class Cdp3201KlineFrameReviewTest {
    private val p=KwpReadProfile(0xF1,1,KwpInitMode.FAST,listOf(0x18,0,0xFF,0),0xEF to 0x8F)
    private val tx=KwpPhysicalFrame.encode(p.ecu,p.tester,p.dtcRequest)
    private val h=CdpKlineValueFormat.HEX_BYTE
    private val d=CdpKlineValueFormat.DECIMAL_WORD
    private fun reply(bytes:ByteArray,hex:Boolean=true)=bytes.joinToString(" ",prefix="*",postfix=" \r"){
        val n=it.toInt() and 255
        if(hex) "%02X".format(java.util.Locale.ROOT,n) else n.toString()
    }
    private fun frame(payload:List<Int>,source:Int=1)=KwpPhysicalFrame.encode(p.tester,source,payload)
    @Test fun matchingFrameWorksForBothFormats() {
        val raw=frame(listOf(0x58,0))
        for((format,hex) in listOf(h to true,d to false)) {
            val r=Cdp3201KlineFrameReview.review(tx,reply(raw,hex),format,p)
            check(r.state==CdpKlineFrameReviewState.MATCHED_READ && r.payload==listOf(0x58,0))
        }
    }
    @Test fun adapterAckNeverMeansRead() {
        for(s in listOf("*1\r","*2\r","*!\r","*No answer to 5baud init!\r"))
            check(Cdp3201KlineFrameReview.review(tx,s,h,p).state==CdpKlineFrameReviewState.INVALID_VCI_REPLY)
        check(Cdp3201KlineFrameReview.review(tx,null,h,p).state==CdpKlineFrameReviewState.NO_RESPONSE)
    }
    @Test fun checksumAndAddressMustMatch() {
        val broken=frame(listOf(0x58,0)).also{it[it.lastIndex]=0}
        check(Cdp3201KlineFrameReview.review(tx,reply(broken),h,p).state==CdpKlineFrameReviewState.INVALID_FRAME)
        check(Cdp3201KlineFrameReview.review(tx,reply(frame(listOf(0x58,0),2)),h,p).state==CdpKlineFrameReviewState.WRONG_ADDRESS)
    }
    @Test fun timeoutPlaceholderCannotBeDecodedEvenWithValidChecksum() {
        val valid=frame(listOf(0x58,0xFF))
        check(KwpFrameDecoder.decode(valid) is KwpFrameResult.Frame)
        check(Cdp3201KlineFrameReview.review(tx,reply(valid),h,p).state==CdpKlineFrameReviewState.AMBIGUOUS_TIMEOUT)
    }
    @Test fun negativeAndPendingAreNotFaultLists() {
        for(n in listOf(0x78,0x11)) {
            val r=Cdp3201KlineFrameReview.review(tx,reply(frame(listOf(0x7F,0x18,n))),h,p)
            check(r.state==(if(n==0x78) CdpKlineFrameReviewState.PENDING else CdpKlineFrameReviewState.ECU_NEGATIVE))
        }
    }
    @Test fun unexpectedServiceAndWrongRequestRejected() {
        val raw=reply(frame(listOf(0x57,0)))
        check(Cdp3201KlineFrameReview.review(tx,raw,h,p).state==CdpKlineFrameReviewState.WRONG_SERVICE)
        val other=KwpPhysicalFrame.encode(2,p.tester,p.dtcRequest)
        check(Cdp3201KlineFrameReview.review(other,raw,h,p).state==CdpKlineFrameReviewState.INVALID_REQUEST)
        check(Cdp3201KlineFrameReview.review(tx,"*256 \r",d,p).state==CdpKlineFrameReviewState.INVALID_VCI_REPLY)
    }
}
