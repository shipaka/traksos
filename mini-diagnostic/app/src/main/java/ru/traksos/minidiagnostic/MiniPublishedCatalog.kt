package ru.traksos.minidiagnostic

import java.io.ByteArrayInputStream
import java.io.DataInputStream
import java.net.URI
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.X509EncodedKeySpec

data class MiniPublishedRow internal constructor(
    val catalogueId:String,val applicabilityId:String,val revision:String,val code:String,
    val title:String,val source:String,val sourceLicense:String,val evidence:String,
    val kind:String,val make:String,val model:String,val generation:String,val variant:String,val system:String,
    val yearFrom:Int,val yearTo:Int
)
data class MiniPublishedVehicle(
    val kind:String,val make:String,val model:String,val year:Int,val generation:String?,val variant:String,val system:String
)
class MiniPublishedCatalog internal constructor(
    val sequence:Int,val issuedAt:Long,val expiresAt:Long,rows:List<MiniPublishedRow>
) {
    private val byCode=rows.groupBy { it.code }
    val rowCount=rows.size
    fun currentAt(now:Long)=now>=issuedAt && now<expiresAt
    // A match is a published reference, not a physical ECU identification or repair instruction.
    // Different catalogue identities are never merged; ambiguous results yield no title.
    fun lookup(code:String,vehicle:MiniPublishedVehicle,now:Long):MiniPublishedRow? {
        if(!currentAt(now)||!MiniPublishedCatalogCodec.validCode(code)||
            vehicle.kind !in listOf("truck","trailer")||vehicle.year !in 1980..2100||
            listOf(vehicle.make,vehicle.model,vehicle.variant,vehicle.system).any { !MiniPublishedCatalogCodec.concrete(it) } ||
            (vehicle.generation!=null&&!MiniPublishedCatalogCodec.concrete(vehicle.generation)))return null
        val found=byCode[code].orEmpty().filter {
            it.kind==vehicle.kind&&it.make.equals(vehicle.make,true)&&it.model.equals(vehicle.model,true)&&
            it.variant.equals(vehicle.variant,true)&&it.system.equals(vehicle.system,true)&&
            vehicle.year in it.yearFrom..it.yearTo&&
            (it.generation.isEmpty()||it.generation.equals(vehicle.generation,true))
        }
        // Even multiple matching applicability rows are held conservatively.
        return found.singleOrNull()
    }
}
object MiniPublishedCatalogCodec {
    const val MAX_BYTES=16*1024*1024
    private const val MAX_ROWS=50000
    private val magic="TRAKDTC1".toByteArray(Charsets.US_ASCII)
    internal fun concrete(v:String)=v.isNotBlank()&&v==v.trim()&&
        v.none{it.code<32||it.code==127||it=='*'}&&
        listOf("unknown","any","all","неизвестно","любой","-").none{it.equals(v,true)}&&
        !v.contains("SCOPE-SHA256:",true)
    internal fun validCode(v:String):Boolean {
        val m=Regex("([0-9]{1,6}):([0-9]{1,2})").matchEntire(v)?:return false
        val spn=m.groupValues[1].toInt();val fmi=m.groupValues[2].toInt()
        return spn<=524287&&fmi<=31&&v=="$spn:$fmi"
    }
    private fun DataInputStream.field(max:Int=2048):String {
        val n=readInt()
        require(n in 0..max && n<=available())
        val b=ByteArray(n);readFully(b)
        val s=Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(b)).toString()
        require(s.none{it.code<32||it.code==127})
        return s
    }
    private fun https(s:String):String {
        val u=URI(s);require(u.scheme.equals("https",true)&&u.host!=null&&u.userInfo==null)
        return s
    }
    private fun trustedKey(spki:ByteArray):ECPublicKey {
        require(spki.size in 64..512)
        val key=KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(spki)) as ECPublicKey
        val p=AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }
            .getParameterSpec(ECParameterSpec::class.java)
        require(key.params.curve==p.curve&&key.params.generator==p.generator&&key.params.order==p.order&&key.params.cofactor==p.cofactor)
        return key
    }
    // The pinned public key is supplied by the trusted application configuration,
    // never taken from the downloaded envelope. Verify exact bytes before parsing rows.
    // This method also accepts expired authenticated envelopes for local rollback checks.
    fun decodeAuthenticated(bytes:ByteArray,trustedSpki:ByteArray):MiniPublishedCatalog {
        require(bytes.size in 41..MAX_BYTES)
        val stream=DataInputStream(ByteArrayInputStream(bytes))
        val actual=ByteArray(8);stream.readFully(actual);require(actual.contentEquals(magic))
        val sequence=stream.readInt();val issued=stream.readLong();val expires=stream.readLong()
        require(sequence>0&&issued>0&&expires>issued&&expires-issued<=7L*86400)
        val payloadSize=stream.readInt()
        require(payloadSize>=4&&payloadSize<=stream.available()-4)
        val signedLength=32+payloadSize
        val payload=ByteArray(payloadSize);stream.readFully(payload)
        val signatureSize=stream.readInt()
        require(signatureSize in 8..80&&signatureSize==stream.available())
        val signature=ByteArray(signatureSize);stream.readFully(signature)
        val verifier=Signature.getInstance("SHA256withECDSA")
        verifier.initVerify(trustedKey(trustedSpki))
        verifier.update(bytes,0,signedLength)
        require(verifier.verify(signature)){"Invalid catalogue signature"}
        val input=DataInputStream(ByteArrayInputStream(payload))
        val count=input.readInt();require(count in 0..MAX_ROWS)
        val rows=ArrayList<MiniPublishedRow>(count)
        val ids=HashSet<Pair<String,String>>()
        repeat(count){
            val id=input.field();val association=input.field();val revision=input.field(64);val code=input.field(16)
            val title=input.field();val source=https(input.field());val license=input.field(1024);val evidence=https(input.field())
            val kind=input.field(16);val make=input.field(512);val model=input.field(512);val generation=input.field(512)
            val variant=input.field(1024);val system=input.field(512);val from=input.readInt();val to=input.readInt()
            require(id.isNotBlank()&&!id.contains("SCOPE-SHA256:",true)&&association.isNotBlank()&&ids.add(id to association))
            require(revision.matches(Regex("[a-f0-9]{64}"))&&validCode(code)&&title.isNotBlank()&&license.isNotBlank())
            require(kind in listOf("truck","trailer")&&listOf(make,model,variant,system).all(::concrete)&&
                (generation.isEmpty()||concrete(generation))&&from in 1980..2100&&to in from..2100)
            rows.add(MiniPublishedRow(id,association,revision,code,title,source,license,evidence,kind,make,model,generation,variant,system,from,to))
        }
        require(input.available()==0)
        return MiniPublishedCatalog(sequence,issued,expires,rows)
    }
    fun decodeCurrent(bytes:ByteArray,trustedSpki:ByteArray,now:Long,minimumSequence:Int=0):MiniPublishedCatalog {
        require(minimumSequence>=0)
        return decodeAuthenticated(bytes,trustedSpki).also{
            require(it.currentAt(now)&&it.sequence>=minimumSequence){"Catalogue expired, future or rolled back"}
        }
    }
}
