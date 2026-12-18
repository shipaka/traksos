package ru.traksos.minidiagnostic

import org.junit.Test

class CdpAddressedKwpEnvelopeRegressionTest {
    @Test fun recordedMrAndBsAddressesRemainDistinct() {
        for (address in listOf("A8", "A4")) {
            val request = checkNotNull(CdpAddressedKwpRequest.parse("*609_114_3_87_${address}_F2_A1_FF_FF_FF_FF_FF_FF"))
            check(request.target == address.toInt(16))
            check(request.tester == 0xF2)
            check(request.service() == 0xA1)
            check(request.hasSingleIdentifier(1))
        }
    }

    @Test fun malformedAddressedEnvelopeIsNotBareService() {
        val frame = "*608_82_A8_F2_21"
        check(CdpAddressedKwpRequest.hasAddressed608Prefix(frame))
        check(CdpAddressedKwpRequest.parse(frame) == null)
    }

    @Test fun nonPaddingBytesCannotBeIgnored() {
        val request = checkNotNull(CdpAddressedKwpRequest.parse("*609_114_3_87_A8_F2_A1_FF_FF_FF_FF_FF_00"))
        check(!request.hasSingleIdentifier(1))
    }
}
