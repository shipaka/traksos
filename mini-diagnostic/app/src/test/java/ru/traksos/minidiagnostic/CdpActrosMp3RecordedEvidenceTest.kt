package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import ru.traksos.minidiagnostic.CdpActrosMp3RecordedReply.Profile
import ru.traksos.minidiagnostic.CdpActrosMp3RecordedEvidence.Context
import ru.traksos.minidiagnostic.CdpActrosMp3RecordedEvidence.Source
import ru.traksos.minidiagnostic.CdpActrosMp3RecordedEvidence.Stage

class CdpActrosMp3RecordedEvidenceTest {
    private val context = Context("MERCEDES_ACTROS_MP3",2013,Source.USB_CAPTURE,"CDP+","3201")
    private fun pair(tx:String,rx:String) = "TX 10 $tx\nRX 20 $rx"
    private val fakeLocalEcho = "*97 3 10 20 30 40 50"
    private val fakeDidEcho = "*98 241 134 " + (0 until 16).joinToString(" ")

    private fun stage(expected:Profile,tx:String,rx:String) =
        CdpActrosMp3RecordedEvidence.inspect(context,expected,pair(tx,rx))?.stage

    @Test fun allNineHaveObservedLanesWithSyntheticIdentityPayloads() {
        for ((module,address) in listOf(Profile.MR to "A8", Profile.BS to "A4",
            Profile.GS to "89", Profile.FR to "02")) {
            assertEquals(Stage.IDENTIFIER_ECHO,
                stage(module,"*608_87_${address}_F2_21_03_FF_FF_FF_FF_FF",fakeLocalEcho))
        }
        for ((module,address) in listOf(Profile.INS to "15", Profile.SUSPENSION to "91",
            Profile.FM to "3D",Profile.GM to "BA")) {
            assertEquals(Stage.IDENTIFIER_ECHO,
                stage(module,"*608_83_${address}_F2_22_F1_86",fakeDidEcho))
        }
        assertEquals(Stage.IDENTIFIER_ECHO,
            stage(Profile.EAPU,"*608_80_40_F2_03_22_F1_86",fakeDidEcho))
    }

    @Test fun bareAdapterAcknowledgmentIsNotEmptyDtcOrIdentifierEvidence() {
        val brakeInit = "*644_07_81_A4_F2_3E"
        val brakeRead = "*609_114_3_87_A4_F2_A1_FF_FF_FF_FF_FF_FF"
        assertEquals(Stage.ADAPTER_SESSION_ACK,stage(Profile.BS,brakeInit,"*2"))
        assertEquals(Stage.ADAPTER_SESSION_ACK,stage(Profile.SUSPENSION,"*644_07_80_91_F2_02_3E_01","*2"))
        assertEquals(Stage.ADAPTER_SESSION_ACK,stage(Profile.EAPU,"*644_07_80_40_F2_01_3E","*2"))
        assertEquals(Stage.DTC_LIST,stage(Profile.BS,brakeRead,"*2 225"))
        assertNull(stage(Profile.BS,brakeInit,"*2 225"))
        assertNull(stage(Profile.BS,brakeRead,"*2"))
        assertNull(stage(Profile.GS,brakeRead,"*2 225"))
        assertNull(stage(Profile.BS,brakeInit.replace("_07_","_06_"),"*2"))
    }

    @Test fun ambiguousSourcesIncorrectEchoAndWrongModulesDoNotQualify() {
        val tx = "*608_80_40_F2_03_22_F1_86"
        for (excluded in listOf(
            Context("MERCEDES_ACTROS_MP3",2013,Source.BLUETOOTH,"CDP+","3201"),
            Context("MERCEDES_ACTROS_MP3",2013,Source.UNKNOWN,"CDP+","3201"),
            Context("MERCEDES_ACTROS_MP3",2012,Source.USB_CAPTURE,"CDP+","3201"),
            Context("MERCEDES_ACTROS_MP4",2013,Source.USB_CAPTURE,"CDP+","3201"),
            Context("SCANIA",2013,Source.USB_CAPTURE,"CDP+","3201"),
            Context("MERCEDES_ACTROS_MP3",2013,Source.USB_CAPTURE,"OTHER","3201"),
            Context("MERCEDES_ACTROS_MP3",2013,Source.USB_CAPTURE,"CDP+","3202")
        )) assertNull(CdpActrosMp3RecordedEvidence.inspect(excluded,Profile.EAPU,pair(tx,fakeDidEcho)))
        assertNull(stage(Profile.INS,tx,fakeDidEcho))
        assertNull(stage(Profile.EAPU,tx.replace("_80_40_F2_03_","_83_40_F2_"),fakeDidEcho))
        assertNull(stage(Profile.EAPU,tx.replace("_F1_86","_F1_85"),fakeDidEcho))
        assertNull(stage(Profile.EAPU,tx,fakeDidEcho.replace("241 134","241 133")))
        assertNull(stage(Profile.EAPU,tx,fakeDidEcho.substringBeforeLast(" ")))
        assertNull(stage(Profile.EAPU,tx,fakeDidEcho.substringBeforeLast(" ")+" 256"))
        assertNull(stage(Profile.EAPU,tx,"*!"))
    }
}
