package ru.traksos.minidiagnostic

import org.junit.Test

class Cdp3201NativeKlineEvidenceTest {
    @Test fun stockImageSwitchIsNotEobdPreparation() {
        for (s in listOf("*650","*651","*650_1","*651\r"))
            check(Cdp3201NativeKlineEvidence.family(s)==Cdp3201NativeKlineEvidence.Family.FIRMWARE_SWITCH)
        for (s in listOf("*652_1","*652_b","*652_c","*653"))
            check(Cdp3201NativeKlineEvidence.family(s)==Cdp3201NativeKlineEvidence.Family.UNSUPPORTED_SELECTION)
    }
    @Test fun nativeFamiliesDistinctFromCanAndGenericEobd() {
        for (s in listOf("*656","*657","*65A","*65a"))
            check(Cdp3201NativeKlineEvidence.family(s)==Cdp3201NativeKlineEvidence.Family.NATIVE_FIVE_BAUD)
        check(Cdp3201NativeKlineEvidence.family("*65B_BC_250")==Cdp3201NativeKlineEvidence.Family.UNKNOWN)
    }
    @Test fun inspectedOffsetsAreVariantSpecific() {
        // Artificial text fixture only. Never a real vehicle command.
        for (v in Cdp3201NativeKlineEvidence.Variant.entries) {
            val s="*"+v.opcode+"_AA_BB_CC_DD_EE"
            val r=checkNotNull(Cdp3201NativeKlineEvidence.inspect(s))
            check(r.variant==v)
            val all=mapOf(4 to 0xAA,7 to 0xBB,10 to 0xCC,13 to 0xDD,16 to 0xEE)
            check(r.fieldsByOffset==all.filterKeys{it in v.readOffsets})
            check(r.selectorPair==(10 to 10))
            check(r.slowInitBytes==if(v==Cdp3201NativeKlineEvidence.Variant.V656) listOf(0xBB,0xCC) else listOf(0xBB))
            check(r.followupByte==if(v==Cdp3201NativeKlineEvidence.Variant.V656) 0xDD else 0xCC)
            check(r.followupDelayArgument==if(v==Cdp3201NativeKlineEvidence.Variant.V656) 0xEE else 0xDD)
        }
    }
    @Test fun twoStageInitRequiresSecondByte() {
        check(Cdp3201NativeKlineEvidence.inspect("*656_AA_BB_ZZ_DD_EE")==null)
    }
    @Test fun exactFirmwareReplyVocabulary() {
        val e=Cdp3201NativeKlineEvidence
        check(e.inspectReply("*No answer to 5baud init!\r").state==Cdp3201NativeKlineEvidence.ReplyState.INIT_NO_ANSWER)
        check(e.inspectReply("*KW1 & KW2 timeout\r").state==Cdp3201NativeKlineEvidence.ReplyState.KEYWORD_TIMEOUT)
        check(e.inspectReply("*Keep alive message error\r").state==Cdp3201NativeKlineEvidence.ReplyState.KEEPALIVE_ERROR)
        check(e.inspectReply("*123\r").decimalValue==123)
        check(e.inspectReply(null).state==Cdp3201NativeKlineEvidence.ReplyState.ABSENT)
        for(s in listOf("*123\r*1\r","*65536\r","*!\r","*123","*\r"))
            check(e.inspectReply(s).state==Cdp3201NativeKlineEvidence.ReplyState.UNKNOWN)
    }
    @Test fun rejectsIncompleteAndNonHexFields() {
        for (s in listOf("*656","*657_AA_BB","*656_AA_BB_CC_DD_ZZ","*657_AA_BB_CC_DD\n","*652_1"))
            check(Cdp3201NativeKlineEvidence.inspect(s)==null)
    }
}
