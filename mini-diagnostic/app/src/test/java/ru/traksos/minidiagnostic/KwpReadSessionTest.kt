package ru.traksos.minidiagnostic

import org.junit.Test

class KwpReadSessionTest {
    private val profile = KwpReadProfile(0xF1,0x01,KwpInitMode.FAST,listOf(0x18,0,0xFF,0))
    private class Port(val reply: ByteArray?,val ready:Boolean=true,val teardown:Boolean=true): KwpReadPort {
        var mode: KwpInitMode?=null
        var sent=0
        var closed=0
        override fun initialize(profile: KwpReadProfile):Boolean { mode=profile.init; return ready }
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
