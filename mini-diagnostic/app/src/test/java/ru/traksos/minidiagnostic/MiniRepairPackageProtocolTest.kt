package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
import java.security.KeyPairGenerator
import java.security.Signature
import java.util.Base64
class MiniRepairPackageProtocolTest {
    @Test fun signedVersionAndPayloadAreBound(){
        val pair=KeyPairGenerator.getInstance("RSA").apply{initialize(2048)}.generateKeyPair()
        val bytes="example".toByteArray()
        val r=MiniRepairRelease(3,bytes.size,MiniRepairPackageProtocol.hash(bytes),"x")
        val sig=Signature.getInstance("SHA256withRSA").run{initSign(pair.private);update(r.message().toByteArray());sign()}
        val signed=r.copy(signature=Base64.getEncoder().encodeToString(sig))
        assertTrue(MiniRepairPackageProtocol.verify(signed,bytes,pair.public.encoded,sig))
        assertFalse(MiniRepairPackageProtocol.verify(signed.copy(version=4),bytes,pair.public.encoded,sig))
        assertFalse(MiniRepairPackageProtocol.verify(signed,"changed".toByteArray(),pair.public.encoded,sig))
        assertFalse(MiniRepairPackageProtocol.accepts(3,2))
        assertFalse(MiniRepairPackageProtocol.accepts(3,3))
        assertTrue(MiniRepairPackageProtocol.accepts(3,4))
    }
}
