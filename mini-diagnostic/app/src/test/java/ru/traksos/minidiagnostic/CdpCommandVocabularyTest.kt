package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class CdpCommandVocabularyTest {
    @Test fun observedRoles(){
        assertEquals(CdpCommandRole.INITIALIZATION,CdpCommandVocabulary.role("*60bc"))
        assertEquals(CdpCommandRole.CAN_CONFIGURATION,CdpCommandVocabulary.role("*668_0_500_7E0_7E8"))
        assertEquals(CdpCommandRole.RECEIVE_MODE,CdpCommandVocabulary.role("*608pN"))
        assertEquals(CdpCommandRole.TIMING,CdpCommandVocabulary.role("*608f00_0A"))
        assertEquals(CdpCommandRole.DTC_READ,CdpCommandVocabulary.role("*608_17_FF_00"))
    }
    @Test fun observedDecimalReply(){
        val r=CdpCommandVocabulary.decodePsaKwpDtc("*608_17_FF_00","*87 1 83 1 19\r")
        assertEquals(CdpCommandVocabulary.KwpReadResult.Records(listOf(0x5301 to 0x13)),r)
    }
    @Test fun zeroAndNegativeDistinct(){
        assertEquals(CdpCommandVocabulary.KwpReadResult.Records(emptyList()),CdpCommandVocabulary.decodePsaKwpDtc("*608_17_FF_00","*87 0\r"))
        assertEquals(CdpCommandVocabulary.KwpReadResult.Negative(17),CdpCommandVocabulary.decodePsaKwpDtc("*608_17_FF_00","*127 23 17\r"))
    }
    @Test fun unknownAndIncompleteNotZero(){
        for(r in listOf("*88 0\r","*87 1 83 1\r","*87 1 256 1 19\r","*87 0","*87 0\r\r"))
            assertEquals(CdpCommandVocabulary.KwpReadResult.Invalid,CdpCommandVocabulary.decodePsaKwpDtc("*608_17_FF_00",r))
        assertEquals(CdpCommandVocabulary.KwpReadResult.Invalid,CdpCommandVocabulary.decodePsaKwpDtc("*203","*87 0\r"))
    }
}
