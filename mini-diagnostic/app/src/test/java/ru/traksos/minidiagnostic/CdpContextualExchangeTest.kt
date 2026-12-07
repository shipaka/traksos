package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpContextualExchangeTest {
    private fun meaning(tx:String,rx:String)=CdpContextualExchange.interpret(tx,rx).meaning
    @Test fun parameterIndexIsComparedToRequest(){
        val tx="*608_21_74"
        assertEquals(CdpExchangeMeaning.PARAMETER_DECIMAL,meaning(tx,"*97 116 1 255"))
        assertEquals(CdpExchangeMeaning.PARAMETER_HEX,meaning(tx,"*97 74 1 255"))
        assertEquals(CdpExchangeMeaning.PARAMETER_MISMATCH,meaning(tx,"*97 75 1 255"))
        assertEquals(CdpExchangeMeaning.PARAMETER_INVALID,meaning(tx,"*97 74 256"))
        assertEquals(CdpExchangeMeaning.PARAMETER_BOTH,meaning("*608_21_09","*97 09 1"))
    }
    @Test fun dtcEvidenceNeverImpliesFaultFreeVehicle(){
        val tx="*608_18_00_FF_00"
        assertEquals(CdpExchangeMeaning.DTC_ZERO,meaning(tx,"*88 0"))
        assertEquals(CdpExchangeMeaning.DTC_NONZERO,meaning(tx,"*88 1 83 1 19"))
        assertEquals(CdpExchangeMeaning.DTC_INCOMPLETE,meaning(tx,"*88 1"))
        assertEquals(CdpExchangeMeaning.DTC_INCOMPLETE,meaning(tx,"*88 0 1"))
        assertEquals(CdpExchangeMeaning.PARAMETER_MISMATCH,meaning(tx,"*97 116"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning("*201","*88 0"))
    }
    @Test fun negativeAndPositiveServiceAssociation(){
        assertEquals(CdpExchangeMeaning.PENDING,meaning("*608_19_02_FF","*127 25 120"))
        assertEquals(CdpExchangeMeaning.NEGATIVE,meaning("*608_19_02_FF","*127 25 49"))
        assertEquals(CdpExchangeMeaning.NEGATIVE_MISMATCH,meaning("*608_19_02_FF","*127 24 49"))
        assertEquals(CdpExchangeMeaning.SERVICE_MATCH,meaning("*608_19_02_FF","*89 2 255"))
        assertEquals(CdpExchangeMeaning.SESSION_REPLY,meaning("*607","*121"))
        assertEquals(CdpExchangeMeaning.ADAPTER_ID,meaning("*201","*3201"))
        assertEquals(CdpExchangeMeaning.ADAPTER_ERROR,meaning("*607","*Wrong cable!"))
    }
    @Test fun udsIdentifierMustMatchAndContainPayload(){
        val tx="*608_22_F1_90"
        assertEquals(CdpExchangeMeaning.IDENTIFIER_MATCH,meaning(tx,"*98 241 144 65"))
        assertEquals(CdpExchangeMeaning.IDENTIFIER_MISMATCH,meaning(tx,"*98 241 145 65"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning(tx,"*98 241 144"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning(tx,"*98 241 144 256"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning("*608_22_F1","*98 241 144 65"))
        assertEquals(CdpExchangeMeaning.NEGATIVE,meaning(tx,"*127 34 49"))
    }
    @Test fun noResponseMarkerRemainsProfileDependent(){
        assertEquals(CdpExchangeMeaning.NO_REPLY_CANDIDATE,meaning("*608_21_FE","*255"))
        assertEquals(CdpExchangeMeaning.NO_REPLY_CANDIDATE,meaning("*608_19_02_FF","*255"))
        assertEquals(CdpExchangeMeaning.ADAPTER_ID,meaning("*201","*255"))
    }
    @Test fun transcriptIntegrationRejectsOverlapAndMissingReply(){
        val summary=CdpTranscriptReview.review("TX *201\nTX *608_17_FF_00\nRX *87 0\nRX *121\nTX *607")!!
        assertTrue(summary.psaKwpObservations.isEmpty())
        assertEquals(listOf(CdpExchangeMeaning.AMBIGUOUS,CdpExchangeMeaning.UNASSOCIATED,CdpExchangeMeaning.MISSING_REPLY),
            summary.contextualFindings.map{it.meaning})
        val clean=CdpTranscriptReview.review("TX *608_21_74\nRX *97 116 1")!!
        assertEquals(CdpExchangeMeaning.PARAMETER_DECIMAL,clean.contextualFindings.single().meaning)
    }
}
