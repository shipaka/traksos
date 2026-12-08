package ru.traksos.minidiagnostic

import org.junit.Test

class Cdp3201KlineNativeWireTest {
    private val p=KwpReadProfile(0xF1,1,KwpInitMode.FAST,listOf(0x18,0,0xFF,0),0xEF to 0x8F)
    private val tx=KwpPhysicalFrame.encode(p.ecu,p.tester,p.dtcRequest)
    @Test fun exactReadCandidateOffsetsAndNoTrailingSeparator() {
        val s=checkNotNull(Cdp3201KlineNativeWire.readCandidate(p,tx))
        check(s=="*508H84 01 F1 18 00 FF 00 8D\r")
        val body=s.removePrefix("*").removeSuffix("\r")
        check(tx.indices.all { i -> body.substring(4+i*3,6+i*3).toInt(16)==(tx[i].toInt() and 255) })
        check(body.length==3*tx.size+3)
    }
    @Test fun rejectsDifferentTargetServiceOrChecksum() {
        val invalid=listOf(KwpPhysicalFrame.encode(2,p.tester,p.dtcRequest),
            KwpPhysicalFrame.encode(1,p.tester,listOf(0x14,0xFF,0xFF)),
            KwpPhysicalFrame.encode(1,p.tester,listOf(0x18,0,0,0)),
            tx.copyOf().also{it[it.lastIndex]=0})
        check(invalid.all{Cdp3201KlineNativeWire.readCandidate(p,it)==null})
    }
    @Test fun closeMustNeverIncludeOptionalVehicleByte() {
        check(Cdp3201KlineNativeWire.isPlainClose("*507\r"))
        for(s in listOf("*507_00\r","*507H14\r","*507 \r","*607\r","*507"))
            check(!Cdp3201KlineNativeWire.isPlainClose(s))
    }
    @Test fun ackIsOnlyAdapterAck() {
        val w=Cdp3201KlineNativeWire
        check(w.closeReply("*1\r")==Cdp3201KlineNativeWire.CloseReply.ADAPTER_ACK)
        check(w.closeReply("*!\r")==Cdp3201KlineNativeWire.CloseReply.ADAPTER_NEGATIVE)
        check(w.closeReply(null)==Cdp3201KlineNativeWire.CloseReply.ABSENT)
        for(s in listOf("*2\r","*1\r*1\r","*1","1"))
            check(w.closeReply(s)==Cdp3201KlineNativeWire.CloseReply.UNKNOWN)
    }
}
