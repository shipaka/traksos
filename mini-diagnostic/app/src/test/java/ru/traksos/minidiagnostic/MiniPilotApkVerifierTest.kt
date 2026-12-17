package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import org.junit.Assert.*
import org.junit.Test

class MiniPilotApkVerifierTest {
    private val bytes="abc".toByteArray()
    private val sha="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    @Test fun exactBytesAndDigestAccepted(){
        val output=ByteArrayOutputStream()
        MiniPilotApkVerifier.copyVerified(ByteArrayInputStream(bytes),output,3L,sha)
        assertArrayEquals(bytes,output.toByteArray())
    }
    @Test fun rejectsShortOversizedAndWrongDigest(){
        for((size,digest) in listOf(2L to sha,4L to sha,3L to "0".repeat(64))){
            assertTrue(runCatching{MiniPilotApkVerifier.copyVerified(ByteArrayInputStream(bytes),ByteArrayOutputStream(),size,digest)}.isFailure)
        }
    }
    @Test fun cancellationStopsWriting(){
        val output=ByteArrayOutputStream()
        assertTrue(runCatching{MiniPilotApkVerifier.copyVerified(ByteArrayInputStream(bytes),output,3L,sha,checkCancelled={error("cancelled")})}.isFailure)
        assertEquals(0,output.size())
    }
}
