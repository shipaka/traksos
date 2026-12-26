package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.security.MessageDigest

class MiniOfflineDtcPackTest {
    private val scope=MiniOfflineDtcScope.from("truck","Example","T1","2023","V1","G1")!!
    private val code=MiniOfflineDtcCode("UDS","0001AF")
    private val label=MiniOfflineDtcLabel("UDS","SOURCE","ECU","0001AF","Короткая подпись")
    private val sae=MiniOfflineDtcLabel("J1939","SOURCE","ECU","84:2","Другая подпись")
    private fun sealed(rows:List<MiniOfflineDtcLabel>,account:String="account",expiry:Long=100L):MiniOfflineDtcPack{
        val pack=MiniOfflineDtcPack(scope,rows,account,expiry,"")
        val prefix=pack.encoded().removeSuffix(",\"version\":\"\"}")+"}"
        val digest=MessageDigest.getInstance("SHA-256").digest(prefix.toByteArray(Charsets.UTF_8)).joinToString(""){"%02x".format(it.toInt() and 255)}
        return pack.copy(version=digest)
    }
    @Test fun exactIdentityAndCanonicalTypedInput(){
        val pack=sealed(listOf(label,sae,label.copy(make="OTHER"),label.copy(ecu="OTHER")))
        assertEquals(label.title,pack.label(MiniOfflineDtcIdentity(code,"SOURCE","ECU")))
        assertEquals(sae.title,pack.label(MiniOfflineDtcIdentity(MiniOfflineDtcCode("J1939","84:2"),"SOURCE","ECU")))
        assertNull(pack.label(MiniOfflineDtcIdentity(code,"Example","ECU")))
        assertNull(pack.label(MiniOfflineDtcIdentity(code,"SOURCE","WRONG")))
        assertNull(pack.label(MiniOfflineDtcIdentity(code.copy(protocol="J1939"),"SOURCE","ECU")))
        assertNull(pack.label(MiniOfflineDtcIdentity(code.copy(code="1AF"),"SOURCE","ECU")))
        assertNull(pack.label(MiniOfflineDtcIdentity(code,"","ECU")))
        assertNull(sealed(listOf(label,label)).label(MiniOfflineDtcIdentity(code,"SOURCE","ECU")))
        assertFalse(MiniOfflineDtcCode("J1939","084:2").valid())
        assertFalse(MiniOfflineDtcCode("J1939","524287:2").valid())
        assertFalse(MiniOfflineDtcCode("J1939","84:32").valid())
    }
    @Test fun exactNodeContractDigest(){
        val pack=sealed(listOf(sae,label))
        // Independent Node createHash(JSON.stringify(payload)), field order from server.
        assertEquals("2790fcf9bd9443676da431a06a6ed53120c3264122a8dea5de493d209183db95",pack.version)
        assertTrue(pack.usable(scope,"account",120L,10L))
    }
    @Test fun exactScopeAndAccountDigestExpiry(){
        val pack=sealed(listOf(label,sae))
        assertTrue(pack.usable(scope,"account",120L,10L))
        assertFalse(pack.usable(scope,"other",120L,10L))
        assertFalse(pack.copy(account="other").usable(scope,"other",120L,10L))
        assertFalse(pack.copy(expiry=110L).usable(scope,"account",120L,10L))
        assertFalse(pack.usable(scope.copy(variant="V2"),"account",120L,10L))
        assertFalse(pack.usable(scope.copy(year=2024),"account",120L,10L))
        assertFalse(pack.usable(scope.copy(generation="G2"),"account",120L,10L))
        assertFalse(pack.usable(scope,"account",120L,100L))
        assertFalse(pack.usable(scope,"account",50L,10L))
        assertFalse(sealed(listOf(label),expiry=100_000_000L).usable(scope,"account",100_000_000L,10L))
        assertFalse(sealed(listOf(label,label)).usable(scope,"account",120L,10L))
        val key=MiniOfflineDtcStore.key(scope,"https://fixture.invalid","account")
        assertNotEquals(key,MiniOfflineDtcStore.key(scope,"https://another.invalid","account"))
        assertNotEquals(key,MiniOfflineDtcStore.key(scope,"https://fixture.invalid","other"))
        assertNotEquals(key,MiniOfflineDtcStore.key(scope.copy(year=2024),"https://fixture.invalid","account"))
        assertNull(MiniOfflineDtcScope.from("truck","Example","T1","2023","V1",""))
        assertNull(MiniOfflineDtcScope.from("truck","Example","*","2023","V1","G1"))
    }
    @Test fun typedDecodersNotDisplayParsing(){
        assertEquals(listOf(code),miniOfflineTypedCodes(TruckOfflineProtocol.UDS,"5902FF0001AF01",null))
        assertEquals(listOf(MiniOfflineDtcCode("J1939","84:2")),miniOfflineTypedCodes(TruckOfflineProtocol.DM1,"00FF54000201","SA 0"))
        assertTrue(miniOfflineTypedCodes(TruckOfflineProtocol.DM1,"00FF54000281","SA 0").isEmpty())
        assertTrue(miniOfflineTypedCodes(TruckOfflineProtocol.DM1,"00FF54000201",null).isEmpty())
        assertTrue(miniOfflineTypedCodes(TruckOfflineProtocol.UDS,"P0299",null).isEmpty())
    }
}
