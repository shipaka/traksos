package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream

class MiniPublishedIntegrationTest {
    private val now=1796238000L
    private val vehicle=MiniPublishedVehicle("truck","TEST","T1",2022,"G2","V1","EDC")
    private val row=MiniPublishedRow("synthetic","a","a".repeat(64),"171:20","Тест",
        "https://example.invalid/manual","test","https://example.invalid/evidence",
        "truck","TEST","T1","G2","V1","EDC",2020,2025)
    private fun context(source:Int=3,time:Long=now)=MiniPublishedDmContext(
        MiniPublishedCatalog(7,now-10,now+3600,listOf(row)),mapOf(source to vehicle),time)
    private fun reject(block:()->Unit){
        try{block();fail("Invalid input accepted")}catch(_:Exception){}
    }
    @Test fun onlyHttpsOriginAndHeaderSafeToken(){
        assertEquals("https://example.invalid/api/mini/published-catalog",MiniCatalogueDownloadPolicy.endpoint("https://example.invalid").toString())
        for(s in listOf("http://example.invalid","https://user@example.invalid","https://example.invalid/path",
            "https://example.invalid?x=y","https://example.invalid#x")) reject{MiniCatalogueDownloadPolicy.endpoint(s)}
        assertTrue(MiniCatalogueDownloadPolicy.validToken("example-token"))
        assertFalse(MiniCatalogueDownloadPolicy.validToken("a\r\nb"))
        assertFalse(MiniCatalogueDownloadPolicy.validToken(""))
    }
    @Test fun boundedReadRequiresExactDeclaredSize(){
        val bytes=byteArrayOf(1,2,3)
        assertArrayEquals(bytes,MiniCatalogueDownloadPolicy.readBounded(ByteArrayInputStream(bytes),3))
        assertArrayEquals(bytes,MiniCatalogueDownloadPolicy.readBounded(ByteArrayInputStream(bytes),-1))
        reject{MiniCatalogueDownloadPolicy.readBounded(ByteArrayInputStream(bytes),2)}
        reject{MiniCatalogueDownloadPolicy.readBounded(ByteArrayInputStream(bytes),MiniPublishedCatalogCodec.MAX_BYTES.toLong()+1)}
    }
    @Test fun dm1ReferencesAreSeparateAndRequireMatchingSource(){
        val raw="00FFAB001401FFFF"
        val plain=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,raw,"3")
        val enriched=TruckOfflineReview.decode(TruckOfflineProtocol.DM1,raw,"3",context())
        assertEquals(plain.details,enriched.details)
        assertEquals(plain.unknownCount,enriched.unknownCount)
        assertEquals(plain.researchHints,enriched.researchHints)
        assertEquals("171:20",enriched.publishedReferences.single().code)
        assertEquals(3,enriched.publishedReferences.single().sourceAddress)
        assertTrue(TruckOfflineReview.decode(TruckOfflineProtocol.DM1,raw,"3",context(4)).publishedReferences.isEmpty())
        assertTrue(TruckOfflineReview.decode(TruckOfflineProtocol.DM1,raw,"3",context(time=now+3600)).publishedReferences.isEmpty())
    }
    @Test fun captureDoesNotApplyOneEcuToAnotherSource(){
        val r=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,
            "0 18FECA03 00 FF AB 00 14 01 FF FF\n1 18FECA04 00 FF AB 00 14 01 FF FF","",context())
        assertEquals(2,r.unknownCount)
        assertEquals(listOf(3),r.publishedReferences.map{it.sourceAddress})
    }
}
