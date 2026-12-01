package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesKwpDtcDecoderTest {
    @Test fun exactRecords(){
        val r=MercedesKwpDtcDecoder.decode("18 02 00 00","58 02 20 05 20 20 3F E0") as MercedesKwpDtcResult.Records
        assertEquals(listOf(MercedesKwpDtc(0x2005,0x20),MercedesKwpDtc(0x203F,0xE0)),r.codes)
    }
    @Test fun negativeAndCount(){
        assertEquals(MercedesKwpDtcResult.Negative(0x78),MercedesKwpDtcDecoder.decode("18020000","7F1878"))
        assertEquals(MercedesKwpDtcResult.CountOnly(261),MercedesKwpDtcDecoder.decode("18E0FF00","580105"))
    }
    @Test fun incompleteAndDuplicateRejected(){
        listOf("58 01 20 05","58 00 01","58 02 20 05 20 20 05 E0","7F 19 11","5900").forEach{
            assertTrue(MercedesKwpDtcDecoder.decode("18020000",it) is MercedesKwpDtcResult.Invalid)
        }
    }
    @Test fun zeroDoesNotMeanHealthy(){
        val r=MercedesKwpDtcDecoder.decode("18020000","5800")
        assertTrue(MercedesKwpDtcDecoder.report(r).contains("состояние ЭБУ неизвестно"))
    }
    @Test fun invalidRequestRejected(){
        assertTrue(MercedesKwpDtcDecoder.decode("19020000","5800") is MercedesKwpDtcResult.Invalid)
    }
}
