package ru.traksos.minidiagnostic

import org.junit.Test

class KwpReadSessionTest {
    private val profile = KwpReadProfile(0xF1,0x01,KwpInitMode.FAST,listOf(0x18,0,0xFF,0),0xEF to 0x8F,slowAddress=1)
    private class Port(val reply: ByteArray?,val ready:Boolean=true,val teardown:Boolean=true,val initEvidence: ((KwpReadProfile)->KwpInitEvidence?)?=null): KwpReadPort {
        var mode: KwpInitMode?=null
        var sent=0
        var closed=0
        override fun initialize(profile: KwpReadProfile):KwpInitEvidence? {
            mode=profile.init
            if(!ready)return null
            if(initEvidence!=null)return initEvidence.invoke(profile)
            return if(profile.init==KwpInitMode.FAST)
                KwpInitEvidence.Fast(KwpPhysicalFrame.encode(1,0xF1,listOf(0x81)),
                    KwpPhysicalFrame.encode(0xF1,1,listOf(0xC1,0xEF,0x8F)))
            else KwpInitEvidence.Slow(1,0x55,0xEF,0x8F,0x70,0xFE)
        }
        override fun exchange(frame:ByteArray,timeoutMs:Long):ByteArray? {
            sent++
            check(timeoutMs==5000L)
            val decoded=KwpFrameDecoder.decode(frame) as KwpFrameResult.Frame
            check(decoded.target==1 && decoded.source==0xF1 && decoded.payload==listOf(0x18,0,0xFF,0))
            return reply
        }
        override fun close():Boolean { closed++; return teardown }
    }
    @Test fun physicalFrameRoundTripsShortAndExtended() {
        for(n in listOf(1,63,64,255)) {
            val p=List(n){it and 255}
            val f=KwpFrameDecoder.decode(KwpPhysicalFrame.encode(1,0xF1,p)) as KwpFrameResult.Frame
            check(f.payload==p && f.separateLength==(n>63))
        }
    }
    @Test fun fastAndFiveBaudUseExplicitProfile() {
        for(mode in KwpInitMode.entries) {
            val p=Port(KwpPhysicalFrame.encode(0xF1,1,listOf(0x58,0)))
            val r=KwpReadSession.run(p,profile.copy(init=mode))
            check(p.mode==mode && p.sent==1 && p.closed==1)
            check(r.state==KwpReadState.READ_REPLY && r.payload==listOf(0x58,0) && r.closeConfirmed)
        }
    }
    @Test fun fastInitRejectsAdapterAckWrongEcuAndUnexpectedKeywords() {
        val request=KwpPhysicalFrame.encode(1,0xF1,listOf(0x81))
        val bad=listOf("*1\r".toByteArray(),
            KwpPhysicalFrame.encode(0xF1,2,listOf(0xC1,0xEF,0x8F)),
            KwpPhysicalFrame.encode(0xF1,1,listOf(0xC1,0x01,0x02)),
            KwpPhysicalFrame.encode(0xF1,1,listOf(0xC1,0xEF)))
        for(response in bad) {
            val p=Port(null,initEvidence={KwpInitEvidence.Fast(request,response)})
            val r=KwpReadSession.run(p,profile)
            check(r.state==KwpReadState.INIT_FAILED && p.sent==0 && p.closed==1)
        }
    }
    @Test fun slowInitRequiresSyncBothComplementsAndProfileKeywords() {
        val slow=profile.copy(init=KwpInitMode.FIVE_BAUD)
        val good=KwpInitEvidence.Slow(1,0x55,0xEF,0x8F,0x70,0xFE)
        check(KwpInitVerifier.matches(slow,good))
        for(e in listOf(good.copy(sync=0),good.copy(invertedKeySent=0),
            good.copy(invertedAddressReceived=0),good.copy(key1=0),
            good.copy(address=2,invertedAddressReceived=0xFD))) {
            val p=Port(null,initEvidence={e})
            check(KwpReadSession.run(p,slow).state==KwpReadState.INIT_FAILED && p.sent==0)
        }
        check(!KwpInitVerifier.matches(profile,good))
        check(runCatching{slow.copy(slowAddress=null)}.isFailure)
    }
    @Test fun noReadAfterFailedInitialization() {
        val p=Port(null,false)
        val r=KwpReadSession.run(p,profile)
        check(r.state==KwpReadState.INIT_FAILED && p.sent==0 && p.closed==1)
    }
    @Test fun rejectsWrongAddressChecksumAndService() {
        val wrong=listOf(KwpPhysicalFrame.encode(0xF1,2,listOf(0x58,0)),
            KwpPhysicalFrame.encode(0xF1,1,listOf(0x58,0)).also{it[it.lastIndex]=0},
            KwpPhysicalFrame.encode(0xF1,1,listOf(0x57,0)))
        for(frame in wrong) {
            val r=KwpReadSession.run(Port(frame),profile)
            check(r.state==KwpReadState.INVALID_REPLY && r.payload.isEmpty())
        }
    }
    @Test fun pendingAndNegativeAreNotFaultLists() {
        for(n in listOf(0x78,0x11)) {
            val r=KwpReadSession.run(Port(KwpPhysicalFrame.encode(0xF1,1,listOf(0x7F,0x18,n))),profile)
            check(r.state==if(n==0x78)KwpReadState.PENDING else KwpReadState.ECU_NEGATIVE)
        }
    }
    @Test fun noResponseAndUnconfirmedCloseAreSeparate() {
        val p=Port(null,teardown=false)
        val r=KwpReadSession.run(p,profile)
        check(r.state==KwpReadState.NO_REPLY && !r.closeConfirmed)
    }
    @Test fun clearingAndWritesNotAllowed() {
        for(sid in listOf(0x14,0x2E,0x31)) check(runCatching{profile.copy(dtcRequest=listOf(sid))}.isFailure)
    }
}
