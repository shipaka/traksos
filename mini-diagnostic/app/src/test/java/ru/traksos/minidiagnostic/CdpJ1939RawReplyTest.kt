package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939RawReplyTest {
    private fun b(s:String)=s.toByteArray(Charsets.US_ASCII)
    private val response="*00 00 FF 6E 00 03 02 FF FF&03 00 FF BE 00 00 01\r"
    @Test fun dm4UsesTheExistingDecimalOrHexCdpFraming(){
        for(reply in listOf("*3 12 110 0 3 2 242 50 64 31 75 130 0 80\r",
            "*03 0C 6E 00 03 02 F2 32 40 1F 4B 82 00 50\r")){
            val parser=CdpJ1939RawReply()
            reply.forEach{parser.feed(b(it.toString()))}
            val normalized=CdpJ1939WireNumbers.forCommand("*608V00_FE_CD",checkNotNull(parser.logical()))
            val frame=checkNotNull(ExtraSnapshot.OBD_FAULTS.decode(65229,normalized,setOf(3))).single()
            check("DM4" in frame && "1000 об/мин" in frame)
        }
    }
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
    @Test fun decimalAndHexReplayHaveIdenticalDtcResults(){
        val hex=fixture()
        val decimal="*0 0 255 110 0 3 2 255 255&3 0 255 190 0 0 1\r"
        val recorded=hex.toMutableList().apply {
            this[2]=this[2].copy(rxChunks=decimal.map{b(it.toString())})
        }
        val a=CdpJ1939RawReplay.replay(hex)
        val d=CdpJ1939RawReplay.replay(recorded)
        check(d.transcriptFailure==null && d.session.failure==null && d.session.closeConfirmed)
        check(d.session.results==a.session.results)
        check((d.session.results.getValue(CdpEmissionRead.DM12) as CdpJ1939Reply.Data)
            .ecus.map{it.codes.single().spn}==listOf(110,190))
        check(recorded[2].rxChunks.fold(ByteArray(0)){bytes,chunk->bytes+chunk}.contentEquals(b(decimal)))
    }

    @Test fun ambiguousOrMixedDataReplayDoesNotGuessCodes(){
        val original=fixture()
        for(raw in listOf("*10 11 12 13 14 15 16\r","*0 0 FF 110 0 3 2\r")){
            // The live driver stops on this logical reply and allows only the
            // existing exact close exchange, not additional data requests.
            val trace=original.take(3).toMutableList().apply{
                this[2]=this[2].copy(rxChunks=listOf(b(raw)))
                add(original.last())
            }
            val r=CdpJ1939RawReplay.replay(trace)
            check(r.transcriptFailure==null && r.consumed==4)
            check(r.session.results[CdpEmissionRead.DM12]==CdpJ1939Reply.Invalid)
            check(r.session.failure=="READ_INVALID_OR_ADAPTER_ERROR" && r.session.closeConfirmed)
            check(r.session.results.size==1)
        }
    }

    @Test fun exactHandshakeAndNoDataAreNotRadixConverted(){
        check(CdpJ1939WireNumbers.forCommand(CdpJ1939Envelope.RESET_OR_CLOSE,"1")=="1")
        check(CdpJ1939WireNumbers.forCommand(CdpJ1939Envelope.INIT_250,"2")=="2")
        val cmd=CdpJ1939Envelope.request(CdpEmissionRead.DM12)
        check(CdpJ1939WireNumbers.forCommand(cmd,"#")=="#")
        check(CdpJ1939WireNumbers.forCommand(cmd,"255")=="FF")
        check(CdpJ1939WireNumbers.forCommand(cmd,"10 11 12")=="")
        val r=CdpJ1939RawReplay.replay(fixture())
        check(r.session.steps.first().logicalReply=="1" && r.session.steps[1].logicalReply=="2")
        check(r.session.results[CdpEmissionRead.DM42]==CdpJ1939Reply.NoData)
    }
}
