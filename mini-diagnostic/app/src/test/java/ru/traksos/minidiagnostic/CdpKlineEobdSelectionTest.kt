package ru.traksos.minidiagnostic

import org.junit.Test

class CdpKlineEobdSelectionTest {
    private fun trace(mode: CdpKlineEobdMode, reply: String?, ready: String = "1",
        close: String? = "1") = listOf(
        CdpKlineEobdObservation("*203","2400"),
        CdpKlineEobdObservation("*650",ready),
        CdpKlineEobdObservation(if (ready == "0") "*651" else mode.selectionCommand,reply),
        CdpKlineEobdObservation("*607",close)
    )
    @Test fun exactOriginalLowercaseHexSelectors() {
        check(CdpKlineEobdMode.entries.map { it.selectionCommand } ==
            listOf("*652_1","*652_b","*652_c","*652_65","*652_66"))
    }
    @Test fun fastSlowAndAutoKeepGenericKwpProtocol() {
        for (m in listOf(CdpKlineEobdMode.FAST,CdpKlineEobdMode.SLOW,CdpKlineEobdMode.AUTO)) {
            val r=CdpKlineEobdSelection.review(m,trace(m,"ISO 14230-4 (KW2000)"))
            check(r.state==CdpKlineEobdState.SELECTED && r.protocol==CdpKlineEobdProtocol.ISO14230 && r.closeConfirmed)
        }
    }
    @Test fun existingProtocolIsNotNewInitialization() {
        val m=CdpKlineEobdMode.FAST
        val r=CdpKlineEobdSelection.review(m,trace(m,"ISO 9141-2 (CARB)","0"))
        check(r.state==CdpKlineEobdState.ALREADY_CONNECTED_REPORTED && r.protocol==CdpKlineEobdProtocol.ISO9141)
    }
    @Test fun rejectsUnknownAndIncompatibleProtocol() {
        val m=CdpKlineEobdMode.FAST
        for (reply in listOf("!","1","ISO 14230-4 (KW2000) Fast","ISO 9141-2 (CARB)","SAE J1939-21"))
            check(CdpKlineEobdSelection.review(m,trace(m,reply)).state==CdpKlineEobdState.UNKNOWN_SELECTION)
    }
    @Test fun noReplyAndCloseAreSeparate() {
        val m=CdpKlineEobdMode.SLOW
        val r=CdpKlineEobdSelection.review(m,trace(m,null,close=null))
        check(r.state==CdpKlineEobdState.NO_RESPONSE && !r.closeConfirmed)
    }
    @Test fun neverAcceptsWrongCommandOrOrder() {
        val m=CdpKlineEobdMode.SLOW
        val t=trace(m,"ISO 14230-4 (KW2000)")
        check(CdpKlineEobdSelection.review(CdpKlineEobdMode.FAST,t).state==CdpKlineEobdState.INCOMPLETE_TRACE)
        check(CdpKlineEobdSelection.review(m,t.reversed()).state==CdpKlineEobdState.INCOMPLETE_TRACE)
    }
}
