package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import ru.traksos.minidiagnostic.CdpActrosMp3RecordedReply.Profile

class MiniOfflineTraceReviewTest {
    private val knownModel="TX 10 *20A\nRX 11 *CDP+"
    private val knownFirmware="TX 20 *201\nRX 21 *3201"
    private val bs="TX 30 *609_114_3_87_A4_F2_A1_FF_FF_FF_FF_FF_FF\nRX 31 "
    private fun review(data:String,source:AutocomOfflineTransport=AutocomOfflineTransport.USB_EXPORT,
                       expected:Profile=Profile.BS,model:String=knownModel,firmware:String=knownFirmware)=
        MiniOfflineTraceReview.review(source,model,firmware,expected,data)

    @Test fun positiveZeroAndAdapterFailureAreDifferentResults(){
        val zero=review(bs+"*2 225")
        assertEquals(MiniTraceReviewStatus.DTC_LIST,zero.status)
        assertTrue(zero.codes.isEmpty())
        assertEquals(MiniTraceReviewStatus.ECU_REPLY_NOT_ESTABLISHED,review(bs+"*!").status)
        assertEquals(MiniTraceReviewStatus.REJECTED_TRACE,review(bs.trim()).status)
        assertEquals(MiniTraceReviewStatus.REJECTED_TRACE,review(bs+"*2").status)
    }

    @Test fun adapterMetadataAndBluetoothDoNotPromoteToEcuRead(){
        val metadata=review("")
        assertEquals(MiniTraceReviewStatus.ADAPTER_ONLY,metadata.status)
        assertEquals("CDP+",metadata.adapterModel)
        assertEquals("3201",metadata.adapterFirmware)
        assertEquals(MiniTraceReviewStatus.TRANSPORT_UNSUPPORTED,
            review(bs+"*2 225",AutocomOfflineTransport.BLUETOOTH_EXPORT).status)
        assertEquals(MiniTraceReviewStatus.TRANSPORT_UNSUPPORTED,
            review(bs+"*2 225",firmware=knownFirmware.replace("3201","3202")).status)
        assertEquals(MiniTraceReviewStatus.ADAPTER_EVIDENCE_MISSING,review(bs+"*2 225",model="CDP+").status)
    }

    @Test fun orderModuleAndStageAreIndependent(){
        assertEquals(MiniTraceReviewStatus.REJECTED_TRACE,review(bs+"*2 225",expected=Profile.GM).status)
        assertEquals(MiniTraceReviewStatus.ADAPTER_EVIDENCE_MISSING,
            review(bs+"*2 225",firmware=knownFirmware.replace("TX 20","TX 9")).status)
        assertEquals(MiniTraceReviewStatus.REJECTED_TRACE,
            review((bs+"*2 225").replace("TX 30","TX 18")).status)
        assertEquals(MiniTraceReviewStatus.ADAPTER_ACK,review("TX 30 *644_07_81_A4_F2_3E\nRX 31 *2").status)
        assertEquals(MiniTraceReviewStatus.IDENTIFIER_ECHO,
            review("TX 30 *608_87_A4_F2_21_03_FF_FF_FF_FF_FF\nRX 31 *97 3 10 20 30 40 50").status)
        assertEquals(listOf("1122"),review(bs+"*6 225 11 22 17 0").codes)
    }
}
