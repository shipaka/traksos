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
        }
    }
    @Test fun rejectsIncompleteAndNonHexFields() {
        for (s in listOf("*656","*657_AA_BB","*656_AA_BB_CC_DD_ZZ","*657_AA_BB_CC_DD\n","*652_1"))
            check(Cdp3201NativeKlineEvidence.inspect(s)==null)
    }
}
