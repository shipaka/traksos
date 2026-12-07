package ru.traksos.minidiagnostic

import org.junit.Test

class CdpJ1939EnvelopeTest {
    @Test fun fixedRequestsAndFraming() {
        val e = CdpJ1939Envelope
        check(CdpEmissionRead.entries.map(e::request) == listOf("*608V00_FE_D4","*608V00_FD_5E","*608V00_FD_5B","*608V00_FD_58"))
        check(e.wire("*608V00_FE_CA") == null && e.wire("*608_14_FF") == null)
        check(e.wire(e.INIT_250)!!.decodeToString() == "*65B_6E_250\r")
    }

    @Test fun groupedEcusAndDtcCandidates() {
        val parsed = CdpJ1939Envelope.parseLogical("00 00 FF 6E 00 03 02 FF FF#&03 00 FF BE 00 00 01& #") as CdpJ1939Reply.Data
        check(parsed.ecus.map { it.source } == listOf(0,3) && parsed.noDataSegments == 1)
        check(parsed.ecus[0].codes.single() == CdpJ1939DtcCandidate(110,3,2))
        check(parsed.ecus[1].codes.single() == CdpJ1939DtcCandidate(190,0,1))
    }

    @Test fun noDataAndInvalidNeverBecomeEmptyVehicleFaultList() {
        val e = CdpJ1939Envelope
        check(e.parseLogical("#") == CdpJ1939Reply.NoData)
        check(e.parseLogical("FF") == CdpJ1939Reply.AdapterError && e.parseLogical("!bad") == CdpJ1939Reply.AdapterError)
        for (s in listOf("*2", "2", "00 00", "FE 00 FF", "00 00 FF 6E", "00 00 FF&00 00 FF", "00 00 #FF", "00 00 FF&", "00 00 FF\r", "00 00 FF 6E 00 03 01 00 00")) check(e.parseLogical(s) == CdpJ1939Reply.Invalid) { s }
        val old = e.parseLogical("00 00 FF 6E 00 03 80") as CdpJ1939Reply.Data
        check(old.ecus.single().unresolvedRecords == 1 && old.ecus.single().codes.isEmpty())
        val none = e.parseLogical("00 00 FF 00 00 00 00 FF FF") as CdpJ1939Reply.Data
        check(none.ecus.single().codes.isEmpty())
    }

    @Test fun completeReferenceSequence() {
        val replies = ArrayDeque(listOf("Sub","2","00 00 FF 6E 00 03 02","#","#","#","Sub"))
        val report = CdpJ1939ReferenceSession.run({ frame,timeout -> check(frame.last()==13.toByte() && timeout<=10000); replies.removeFirst() })
        check(report.steps.size==7 && report.results.size==4 && report.failure==null && report.closeConfirmed)
    }

    @Test fun abortTimeoutAndTeardown() {
        val wrong = ArrayDeque(listOf("Sub","12","Sub"))
        val blocked = CdpJ1939ReferenceSession.run({ _,_ -> wrong.removeFirst() })
        check(blocked.steps.size==3 && blocked.results.isEmpty() && blocked.failure=="INIT_UNCONFIRMED" && blocked.closeConfirmed)
        val missing = ArrayDeque(listOf<String?>("Sub","2",null,"Sub"))
        val stopped = CdpJ1939ReferenceSession.run({ _,_ -> missing.removeFirst() })
        check(stopped.failure=="READ_NO_RESPONSE" && stopped.steps.size==4 && stopped.closeConfirmed)
        val noClose = ArrayDeque(listOf<String?>("Sub","2","#","#","#","#",null))
        val incomplete = CdpJ1939ReferenceSession.run({ _,_ -> noClose.removeFirst() })
        check(incomplete.failure=="CLOSE_UNCONFIRMED" && !incomplete.closeConfirmed)
        val reset = CdpJ1939ReferenceSession.run({ _,_ -> "1" })
        check(reset.failure=="RESET_UNCONFIRMED" && reset.steps.size==1)
        var calls=0
        val cancel = CdpJ1939ReferenceSession.run({ _,_ -> if(++calls==2) "2" else "Sub" }, { calls < 2 })
        check(cancel.failure=="CANCELLED" && cancel.steps.size==3 && cancel.closeConfirmed)
    }
}
