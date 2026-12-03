package ru.traksos.minidiagnostic

import java.security.MessageDigest
import org.junit.Assert.*
import org.junit.Test

class MiniAnnotationTransportTest {
    private val id="00000000-0000-4000-8000-000000000001"
    private val other="00000000-0000-4000-8000-000000000002"
    private fun classify(status:Int,ack:String?=null,error:String?=null)=
        MiniAnnotationTransportPolicy.classify(status,id,ack,error)
    @Test fun onlyHttpsOriginWithoutCredentialsPathOrQuery(){
        assertEquals("https://example.test",MiniAnnotationTransportPolicy.origin("https://example.test/").toString())
        assertEquals("https://example.test:8443",MiniAnnotationTransportPolicy.origin("https://example.test:8443").toString())
        for(raw in listOf("http://example.test","https://u:p@example.test","https://example.test/api",
            "https://example.test?x=1","https://example.test/#x","//example.test","https://example.test:99999","")){
            assertNull(MiniAnnotationTransportPolicy.origin(raw))
        }
    }
    @Test fun credentialsRequireCanonicalAccountAndKey(){
        assertTrue(MiniAnnotationTransportPolicy.validCredential(MiniAnnotationCredential(id,"a".repeat(64))))
        assertFalse(MiniAnnotationTransportPolicy.validCredential(MiniAnnotationCredential("bad","a".repeat(64))))
        assertFalse(MiniAnnotationTransportPolicy.validCredential(MiniAnnotationCredential(id,"A".repeat(64))))
    }
    @Test fun exactAckOnly(){
        assertEquals(MiniAnnotationReply.Accepted(id),classify(200,id))
        assertEquals(MiniAnnotationReply.Rejected(MiniAnnotationBlock.UNEXPECTED),classify(200,other))
        assertEquals(MiniAnnotationReply.Rejected(MiniAnnotationBlock.UNEXPECTED),classify(200))
        assertEquals(MiniAnnotationReply.Rejected(MiniAnnotationBlock.UNEXPECTED),classify(201,id))
    }
    @Test fun temporaryFailuresRetainQueue(){
        for(status in listOf(408,425,429,500,502,503,599))assertEquals(MiniAnnotationReply.Retry,classify(status))
    }
    @Test fun permissionAndPayloadErrorsBlock(){
        for(status in listOf(401,403,404))assertEquals(MiniAnnotationReply.Rejected(MiniAnnotationBlock.ACCESS),classify(status))
        for(status in listOf(400,413,415,422))assertEquals(MiniAnnotationReply.Rejected(MiniAnnotationBlock.INVALID),classify(status))
    }
    @Test fun conflictAndCapacityRequireExactErrorCode(){
        assertEquals(MiniAnnotationReply.Rejected(MiniAnnotationBlock.CONFLICT),classify(409,error="mini_annotation_conflict"))
        assertEquals(MiniAnnotationReply.Rejected(MiniAnnotationBlock.CAPACITY),classify(409,error="mini_annotation_capacity"))
        assertEquals(MiniAnnotationReply.Rejected(MiniAnnotationBlock.UNEXPECTED),classify(409,error="other"))
    }
    @Test fun redirectsCannotBeAccepted(){
        for(status in listOf(301,302,303,307,308))
            assertEquals(MiniAnnotationReply.Rejected(MiniAnnotationBlock.UNEXPECTED),classify(status,id))
    }
    @Test fun originalPhotoBytesMustMatchExactDigestAndLength(){
        val bytes=ByteArray(1200){7}
        val sha=MessageDigest.getInstance("SHA-256").digest(bytes)
            .joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
        val p=MiniAnnotationPhoto(id,"image/jpeg",bytes.size,sha)
        assertTrue(MiniAnnotationTransportPolicy.verifyPhoto(p,bytes))
        assertFalse(MiniAnnotationTransportPolicy.verifyPhoto(p,bytes.copyOf(1199)))
        val changed=bytes.copyOf();changed[0]=8
        assertFalse(MiniAnnotationTransportPolicy.verifyPhoto(p,changed))
        assertFalse(MiniAnnotationTransportPolicy.verifyPhoto(p.copy(mediaType="image/svg+xml"),bytes))
        assertFalse(MiniAnnotationTransportPolicy.verifyPhoto(p.copy(sizeBytes=600001),bytes))
    }
}
