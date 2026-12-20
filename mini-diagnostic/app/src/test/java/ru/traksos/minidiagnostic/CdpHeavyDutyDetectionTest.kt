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
    private val prep=listOf(true to "*650",false to "*1")
    private val selection=true to "*652_9_8"
    @Test fun allNineNamesStayIndependentOfAttemptedRoutes(){
        val prior=listOf(true to "*65B_6E_250",false to "*!")
        for(family in listOf("15765","27145"))for(bits in listOf(11,29))for(rate in listOf(250,500)){
            val rows=CdpRecordedSelection.review(prior+prep+selection+(false to "*ISO $family-4 (CAN $bits-$rate)"))
            check(rows.any{it.contains(family) && it.contains("$bits бит") && it.contains("$rate кбит/с")})
            check(rows.any{it.contains("отказ открытия")})
        }
        val rows=CdpRecordedSelection.review(prior+prep+selection+(false to "*SAE J1939-21"))
        check(rows.any{it.contains("скорость не указана")})
    }
    @Test fun noSelectionFromOverlapOrStaleReply(){
        val rx=false to "*ISO 27145-4 (CAN 29-500)"
        for(frames in listOf(listOf(selection,rx),prep+selection+rx+rx,prep+selection+selection+rx,
            listOf(true to "*650",false to "*0",selection,rx),prep+(true to "*607")+(false to "*1")+selection+rx)){
            check(CdpRecordedSelection.review(frames).none{it.contains("WWH-OBD")})
        }
    }
}
