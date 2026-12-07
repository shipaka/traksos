package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939RawReplyTest {
    private fun b(s:String)=s.toByteArray(Charsets.US_ASCII)
    private val response="*00 00 FF 6E 00 03 02 FF FF&03 00 FF BE 00 00 01\r"
    private fun fixture(): List<CdpJ1939RecordedExchange> {
        val commands=listOf("*607","*65B_6E_250")+listOf(CdpEmissionRead.DM12,CdpEmissionRead.DM42,CdpEmissionRead.DM45,CdpEmissionRead.DM48).map(CdpJ1939Envelope::request)+"*607"
        val replies=listOf("*1\r","*2\r",response,"*#\r","*#\r","*#\r","*1\r")
        return commands.zip(replies).map { (t,r) -> CdpJ1939RecordedExchange(b(t+"\r"),r.map{b(it.toString())}) }
    }
    @Test fun everySplitBoundary() {
        for (i in 0..response.length) {
            val f=CdpJ1939RawReply()
            f.feed(b(response.take(i)))
            f.feed(b(response.drop(i)))
            check(f.logical()==response.drop(1).dropLast(1))
        }
    }
    @Test fun rejectsMalformedAndExtraFrames() {
        for (bad in listOf("2\r","**2\r","*2\r*2\r","*2\n","*\r","*2\r ","*2\u0000\r","*"+"A".repeat(16385)+"\r")) {
            val f=CdpJ1939RawReply()
            f.feed(b(bad))
            check(f.logical()==null) { bad.take(30) }
        }
        val f=CdpJ1939RawReply()
        check(f.feed(b("*2"))==CdpRawReplyState.WAITING && f.logical()==null)
        f.feed(b("\r"))
        check(f.logical()=="2")
        f.feed(b("\r"))
        check(f.logical()==null)
    }
    @Test fun fullRawTranscript() {
        val result=CdpJ1939RawReplay.replay(fixture())
        check(result.transcriptFailure==null && result.consumed==7 && result.session.failure==null && result.session.closeConfirmed)
        check((result.session.results[CdpEmissionRead.DM12] as CdpJ1939Reply.Data).ecus.size==2)
    }
    @Test fun mismatchTruncationAndBounds() {
        val fixture=fixture()
        check(CdpJ1939RawReplay.replay(fixture.dropLast(1)).transcriptFailure=="MISSING_OR_MISMATCHED_TX")
        check(CdpJ1939RawReplay.replay(fixture.toMutableList().apply{this[1]=this[1].copy(tx=b("*650\r"))}).transcriptFailure=="MISSING_OR_MISMATCHED_TX")
        check(CdpJ1939RawReplay.replay(fixture.toMutableList().apply{this[2]=this[2].copy(rxChunks=listOf(b("*#")))}).transcriptFailure=="INCOMPLETE_OR_INVALID_RX")
        check(CdpJ1939RawReplay.replay(fixture+fixture[0]).transcriptFailure=="EXCHANGE_LIMIT")
        check(CdpJ1939RawReplay.replay(fixture.toMutableList().apply{this[2]=this[2].copy(rxChunks=listOf(byteArrayOf()))}).transcriptFailure=="RX_LIMIT_OR_EMPTY_CHUNK")
    }
}
