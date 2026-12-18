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
        assertEquals(listOf(CdpExchangeMeaning.AMBIGUOUS,CdpExchangeMeaning.AMBIGUOUS,CdpExchangeMeaning.AMBIGUOUS),
            summary.contextualFindings.map{it.meaning})
        val clean=CdpTranscriptReview.review("TX *608_21_74\nRX *97 116 1")!!
        assertEquals(CdpExchangeMeaning.PARAMETER_DECIMAL,clean.contextualFindings.single().meaning)
    }

    @Test fun addressedHeaderIsNotTheDiagnosticService(){
        // Synthetic payloads; the wire envelope alone is modeled on the captured profile.
        val tx="*608_87_A8_F2_21_03_FF_FF_FF_FF_FF"
        val finding=CdpContextualExchange.interpret(tx,"*97 3 1 2")
        assertEquals(CdpExchangeMeaning.PARAMETER_DECIMAL,finding.meaning)
        assertTrue(finding.detail.contains("0xA8"))
        assertTrue(finding.detail.contains("источник ответа не подтверждён"))
        assertEquals(CdpExchangeMeaning.PARAMETER_MISMATCH,meaning(tx,"*97 4 1"))
        assertEquals(CdpExchangeMeaning.PENDING,meaning(tx,"*127 33 120"))
        assertEquals(CdpExchangeMeaning.NEGATIVE_MISMATCH,meaning(tx,"*127 135 49"))
        assertEquals(CdpExchangeMeaning.ADDRESSED_ADAPTER_MARKER,meaning(tx,"*!"))
        assertEquals(CdpExchangeMeaning.ADDRESSED_ADAPTER_MARKER,meaning(tx,"*255"))
    }
    @Test fun addressedDidRequiresExactIdentifierAndPadding(){
        val tx="*608_87_A4_F2_22_1D_02_FF_FF_FF_FF"
        assertEquals(CdpExchangeMeaning.IDENTIFIER_MATCH,meaning(tx,"*98 29 2 1"))
        assertEquals(CdpExchangeMeaning.IDENTIFIER_MISMATCH,meaning(tx,"*98 29 4 1"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning(tx,"*98 29 2"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning(tx.replace("_FF_FF_FF_FF","_01_FF_FF_FF"),"*98 29 2 1"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning("*608_87_A4_F2_22_1D_02","*98 29 2 1"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning("*608_83_A4_F2_22_1D_02_FF","*98 29 2 1"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning("*608_83_A4_F1_22_1D_02","*98 29 2 1"))
        assertEquals(CdpExchangeMeaning.IDENTIFIER_MATCH,meaning("*608_83_BA_F2_22_F1_86","*98 241 134 1"))
    }
    @Test fun addressedDtcSharesTheConservativeExistingEvidence(){
        val tx="*608_84_BA_F2_18_02_FF_FF"
        assertEquals(CdpExchangeMeaning.DTC_NONZERO,meaning(tx,"*88 2 1 2 3 4 5 6"))
        assertEquals(CdpExchangeMeaning.DTC_INCOMPLETE,meaning(tx,"*88 2"))
        assertEquals(CdpExchangeMeaning.DTC_ZERO,meaning(tx,"*88 0"))
        val evidence=CdpDtcResponseEvidence.observe(tx+"\r","*88 0\r")
        assertFalse(evidence.noFaultsVerified)
        assertFalse(evidence.ecuReadVerified)
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning("*608_84_BA_F2_18_02_FF","*88 0"))
        assertEquals(CdpExchangeMeaning.SERVICE_MATCH,meaning("*608_83_BA_F2_17_01_02","*87 1 1 2 3"))
    }
    @Test fun addressedSessionAndClearRepliesRemainOnlyCandidates(){
        assertEquals(CdpExchangeMeaning.SESSION_REPLY,meaning("*644_07_81_A4_F2_3E","*2"))
        assertEquals(CdpExchangeMeaning.SESSION_REPLY,meaning("*64B_07_81_A8_F2_3E","*2"))
        assertEquals(CdpExchangeMeaning.SESSION_REPLY,meaning("*607_81_A8_F2_82","*1"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning("*644_08_81_A4_F2_3E","*2"))
        val clear=meaning("*608_87_A4_F2_14_FF_FF_FF_FF_FF_FF","*84 1")
        assertEquals(CdpExchangeMeaning.CLEAR_ACK_CANDIDATE,clear)
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning("*608_87_A4_F2_14_FF_FF_FF_FF_FF_FF","*84 256"))
        assertEquals(CdpExchangeMeaning.UNKNOWN,meaning("*609_114_3_81_A4_F2_A1","*6 225 1 2 3 4"))
    }
    @Test fun pendingResponseKeepsRequestUntilFinalReply(){
        val tx="*608_19_02_FF"
        val findings=CdpContextualExchange.review(listOf(true to tx,false to "*127 25 120",false to "*127 25 120",false to "*89 2 255"))
        assertEquals(listOf(CdpExchangeMeaning.PENDING,CdpExchangeMeaning.PENDING,CdpExchangeMeaning.SERVICE_MATCH),findings.map{it.meaning})
    }
    @Test fun pendingWithoutFinalReplyRemainsIncomplete(){
        val findings=CdpContextualExchange.review(listOf(true to "*608_19_02_FF",false to "*127 25 120"))
        assertEquals(listOf(CdpExchangeMeaning.PENDING,CdpExchangeMeaning.MISSING_REPLY),findings.map{it.meaning})
    }
    @Test fun newRequestDuringPendingIsAmbiguous(){
        val findings=CdpContextualExchange.review(listOf(true to "*608_19_02_FF",false to "*127 25 120",true to "*608_21_74",false to "*97 116 1"))
        assertEquals(listOf(CdpExchangeMeaning.PENDING,CdpExchangeMeaning.AMBIGUOUS,CdpExchangeMeaning.AMBIGUOUS),findings.map{it.meaning})
    }
    @Test fun addressed609PendingAndNegativeAreNotLost(){
        val tx="*609_114_3_87_A8_F2_A1_FF_FF_FF_FF_FF_FF"
        check(CdpContextualExchange.interpret(tx,"*127 161 120").meaning==CdpExchangeMeaning.PENDING)
        check(CdpContextualExchange.interpret(tx,"*127 161 49").meaning==CdpExchangeMeaning.NEGATIVE)
        check(CdpContextualExchange.interpret(tx,"*127 33 120").meaning==CdpExchangeMeaning.NEGATIVE_MISMATCH)
    }
    @Test fun overlapCannotBeClearedByAnArbitraryReply(){
        val lines=listOf(true to "*608_21_74",true to "*608_21_75",
            false to "*97 116 1",true to "*608_21_76",false to "*97 118 1")
        val findings=CdpContextualExchange.review(lines)
        assertEquals(List(3){CdpExchangeMeaning.AMBIGUOUS},findings.map{it.meaning})
    }
}

