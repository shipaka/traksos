package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test

class AutocomSppInfoTest {
    @Test fun recognizesSppIgnoringCase(){
        val text=AutocomSppInfo.describe(3,listOf(AutocomSppInfo.SPP_UUID.uppercase()))
        assertTrue(text.contains("Dual"))
        assertTrue(text.contains("SPP указан"))
    }
    @Test fun absentCacheNotProofOfFailure(){
        assertTrue(AutocomSppInfo.describe(1,null).contains("кеш UUID пуст"))
        assertTrue(AutocomSppInfo.describe(2,listOf("other")).contains("SPP не указан"))
    }
    @Test fun distinguishesConnectionFromMetadataFailure(){
        assertTrue(AutocomSppInfo.failure(false,true).contains("команды не отправлялись"))
        assertTrue(AutocomSppInfo.failure(true,true).contains("мог быть отправлен"))
    }
}
