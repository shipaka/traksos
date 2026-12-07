package ru.traksos.minidiagnostic

import org.junit.Test

class CdpHeavyDutyDetectionTest {
    @Test fun preparationRequiresExactReply() {
        val d=CdpHeavyDutyDetection
        check(d.prepare("1")==CdpHeavyDutyDecision.SelectionRequested)
        check(d.prepare("0")==CdpHeavyDutyDecision.InitializationRejected)
        for(s in listOf("", "12", "*1", "1\r", " 1")) check(d.prepare(s)==CdpHeavyDutyDecision.Unknown)
    }
    @Test fun exactNineHeavyDutyProtocols() {
        val d=CdpHeavyDutyDetection
        check(d.selection("SAE J1939-21")==CdpHeavyDutyDecision.Detected(CdpHeavyDutyProtocol(CdpHeavyDutyFamily.J1939,29,null)))
        for(bits in listOf(11,29)) for(rate in listOf(250,500)) {
            check(d.selection("ISO 15765-4 (CAN $bits-$rate)")==CdpHeavyDutyDecision.Detected(CdpHeavyDutyProtocol(CdpHeavyDutyFamily.ISO15765,bits,rate)))
            check(d.selection("ISO 27145-4 (CAN $bits-$rate)")==CdpHeavyDutyDecision.Detected(CdpHeavyDutyProtocol(CdpHeavyDutyFamily.WWH_OBD,bits,rate)))
        }
    }
    @Test fun rejectsNonTruckOrUnconfirmedReplies() {
        for(s in listOf("1","SAE J1939","ISO 9141-2 (CARB)","ISO 14230-4 (KW2000)","ISO 519-4 (SAE-J1850 PWM)","ISO 15765-4 (CAN 29-125)","SAE J1939-21\r","*SAE J1939-21","SAE J1939-21&SAE J1939-21","")) check(CdpHeavyDutyDetection.selection(s)==CdpHeavyDutyDecision.Unknown)
    }
}
