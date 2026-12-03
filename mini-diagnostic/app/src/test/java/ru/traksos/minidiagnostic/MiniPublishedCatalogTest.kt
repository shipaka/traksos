package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec

class MiniPublishedCatalogTest {
    private val keys=KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    private val issued=1796238000L
    private val expires=issued+86400
    private val vehicle=MiniPublishedVehicle("truck","TEST","T1",2022,"G2","V1","EDC")
    private fun pack(sequence:Int=7,rows:Int=1,code:String="171:20",id:String="synthetic",duplicate:Boolean=false,
                     issuedAt:Long=issued,expiresAt:Long=expires):ByteArray {
        val payload=ByteArrayOutputStream()
        DataOutputStream(payload).use { out ->
            fun field(s:String){val b=s.toByteArray(Charsets.UTF_8);out.writeInt(b.size);out.write(b)}
            out.writeInt(rows)
            repeat(rows){i->
                field(if(duplicate)id else "$id-$i");field("a");field("a".repeat(64));field(code)
                field("Тестовая запись");field("https://example.invalid/manual");field("test");field("https://example.invalid/evidence")
                field("truck");field("TEST");field("T1");field("G2");field("V1");field("EDC")
                out.writeInt(2020);out.writeInt(2025)
            }
        }
        val body=ByteArrayOutputStream()
        DataOutputStream(body).use { out ->
            out.write("TRAKDTC1".toByteArray(Charsets.US_ASCII))
            out.writeInt(sequence);out.writeLong(issuedAt);out.writeLong(expiresAt)
            out.writeInt(payload.size());out.write(payload.toByteArray())
        }
        val sig=Signature.getInstance("SHA256withECDSA").run{initSign(keys.private);update(body.toByteArray());sign()}
        val envelope=ByteArrayOutputStream()
        DataOutputStream(envelope).use{it.write(body.toByteArray());it.writeInt(sig.size);it.write(sig)}
        return envelope.toByteArray()
    }
    private fun rejected(block:()->Unit){
        try{block();fail("Invalid package accepted")}catch(_:Exception){}
    }
    @Test fun exactLookupAndSource(){
        val c=MiniPublishedCatalogCodec.decodeCurrent(pack(),keys.public.encoded,issued)
        assertEquals(7,c.sequence);assertEquals(1,c.rowCount)
        val r=c.lookup("171:20",vehicle,issued)!!
        assertEquals("Тестовая запись",r.title);assertEquals("https://example.invalid/manual",r.source)
    }
    @Test fun mismatchedContextDoesNotFallback(){
        val c=MiniPublishedCatalogCodec.decodeCurrent(pack(),keys.public.encoded,issued)
        for(v in listOf(vehicle.copy(kind="trailer"),vehicle.copy(make="OTHER"),vehicle.copy(model="T2"),
            vehicle.copy(year=2019),vehicle.copy(generation=null),vehicle.copy(variant="V2"),vehicle.copy(system="ABS")))
            assertNull(c.lookup("171:20",v,issued))
        assertNull(c.lookup("171:21",vehicle,issued));assertNull(c.lookup("00171:20",vehicle,issued))
    }
    @Test fun changedBytesAndUntrustedKeyAreRefused(){
        val bytes=pack();bytes[11]=(bytes[11].toInt() xor 1).toByte()
        rejected{MiniPublishedCatalogCodec.decodeAuthenticated(bytes,keys.public.encoded)}
        val other=KeyPairGenerator.getInstance("EC").apply{initialize(ECGenParameterSpec("secp256r1"))}.generateKeyPair()
        rejected{MiniPublishedCatalogCodec.decodeAuthenticated(pack(),other.public.encoded)}
        rejected{MiniPublishedCatalogCodec.decodeAuthenticated(pack()+byteArrayOf(0),keys.public.encoded)}
    }
    @Test fun expiredFutureAndRollbackVersionsAreRefused(){
        val bytes=pack()
        rejected{MiniPublishedCatalogCodec.decodeCurrent(bytes,keys.public.encoded,expires)}
        rejected{MiniPublishedCatalogCodec.decodeCurrent(bytes,keys.public.encoded,issued-1)}
        rejected{MiniPublishedCatalogCodec.decodeCurrent(bytes,keys.public.encoded,issued,8)}
        assertEquals(7,MiniPublishedCatalogCodec.decodeAuthenticated(bytes,keys.public.encoded).sequence)
        val c=MiniPublishedCatalogCodec.decodeCurrent(bytes,keys.public.encoded,issued)
        assertNull(c.lookup("171:20",vehicle,expires))
    }
    @Test fun invalidRowsAndMetadataAreRefusedEvenWhenSigned(){
        for(b in listOf(pack(code="171:32"),pack(id="SCOPE-SHA256:TEST"),pack(rows=2,duplicate=true),pack(sequence=0),
            pack(expiresAt=issued+8*86400)))
            rejected{MiniPublishedCatalogCodec.decodeAuthenticated(b,keys.public.encoded)}
    }
    @Test fun emptyOrAmbiguousCatalogueDoesNotInventMeaning(){
        for(n in listOf(0,2)){
            val c=MiniPublishedCatalogCodec.decodeCurrent(pack(rows=n),keys.public.encoded,issued)
            assertNull(c.lookup("171:20",vehicle,issued))
        }
    }
}
