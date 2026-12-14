package ru.traksos.minidiagnostic

import android.content.Context
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyFactory
import java.security.Signature
import java.security.interfaces.RSAPublicKey
import java.security.spec.X509EncodedKeySpec

internal object MiniFounderGrant {
    private const val MAX=4096
    private val id=Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
    private val hex=Regex("[a-f0-9]{64}")
    private fun file(c:Context)=AtomicFile(File(c.noBackupFilesDir,"mini-founder-grant-v1.json"))
    fun enabled()=BuildConfig.MINI_FOUNDER_REQUIRED
    private fun valid(raw:ByteArray):Boolean=runCatching{
        if(raw.size !in 1..MAX)return false
        val g=JSONObject(String(raw,Charsets.UTF_8))
        val license=g.getString("licenseId");val fingerprint=g.getString("deviceFingerprint")
        if(!id.matches(license)||!hex.matches(fingerprint)||fingerprint!=MiniLicenseDeviceKey.fingerprint()||
            g.getString("plan")!="PROFESSIONAL"||g.getString("term")!="LIFETIME")return false
        val pub=KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(Base64.decode(BuildConfig.MINI_FOUNDER_PUBLIC_KEY,Base64.DEFAULT))) as RSAPublicKey
        if(pub.modulus.bitLength() !in 2048..4096)return false
        val bytes=listOf("TRAKSOS-MINI-FOUNDER-GRANT-V1",license,fingerprint,"PROFESSIONAL","LIFETIME").joinToString("\n").toByteArray(Charsets.US_ASCII)
        Signature.getInstance("SHA256withRSA").apply{initVerify(pub);update(bytes)}.verify(Base64.decode(g.getString("signature"),Base64.DEFAULT))
    }.getOrDefault(false)
    fun active(c:Context)=runCatching{file(c).openRead().use{valid(it.readNBytesCompat(MAX+1))}}.getOrDefault(false)
    private fun java.io.InputStream.readNBytesCompat(max:Int):ByteArray{
        val out=ByteArrayOutputStream();val b=ByteArray(512)
        while(out.size()<max){val n=read(b,0,minOf(b.size,max-out.size()));if(n<0)break;if(n==0)error("Read");out.write(b,0,n)}
        return out.toByteArray()
    }
    private fun request(path:String,body:JSONObject,max:Int=MAX):ByteArray{
        check(enabled()&&BuildConfig.MINI_API_URL=="https://traksos.ru")
        val conn=URL(BuildConfig.MINI_API_URL+path).openConnection() as HttpURLConnection
        try{
            conn.instanceFollowRedirects=false;conn.connectTimeout=10000;conn.readTimeout=10000
            conn.requestMethod="POST";conn.doOutput=true;conn.setRequestProperty("Content-Type","application/json")
            val payload=body.toString().toByteArray(Charsets.UTF_8)
            conn.setFixedLengthStreamingMode(payload.size)
            conn.outputStream.use{it.write(payload)}
            if(conn.responseCode!=200)error("Activation unavailable")
            return conn.inputStream.use{it.readNBytesCompat(max+1)}.also{require(it.size in 1..max)}
        }finally{conn.disconnect()}
    }
    // Independent from the paid history subscription. A server challenge and
    // the current device key prove access; the activation code is never resent.
    fun specialFieldCards(c:Context,query:MiniSpecialFieldRequest):List<MiniSpecialFieldRow>{
        query.encoded()
        val raw=file(c).openRead().use{it.readNBytesCompat(MAX+1)}
        require(valid(raw))
        val local=JSONObject(String(raw,Charsets.UTF_8))
        val license=local.getString("licenseId")
        val fingerprint=local.getString("deviceFingerprint")
        val identity=JSONObject().put("licenseId",license).put("deviceFingerprint",fingerprint)
        val challenge=JSONObject(String(request("/api/mini/founder/special-field/challenge",identity),Charsets.UTF_8))
        require(challenge.getString("accountId")==license&&challenge.getString("purpose")=="FIELD_REFERENCE")
        val challengeId=challenge.getString("challengeId")
        val proof=MiniLicenseDeviceKey.proof(license,challengeId,challenge.getString("nonce"),"FIELD_REFERENCE",challenge.getLong("expiresAt"))
        val body=JSONObject().put("licenseId",license).put("deviceFingerprint",fingerprint)
            .put("challengeId",challengeId).put("publicSpki",proof.publicSpki).put("signature",proof.signature)
            .put("query",query.query).put("make",query.make).put("model",query.model).put("year",query.year)
        val response=JSONObject(String(request("/api/mini/founder/special-field/search",body,100000),Charsets.UTF_8))
        val rows=MiniSpecialFieldCatalog.parse(response,license)
        require(file(c).openRead().use{it.readNBytesCompat(MAX+1)}.contentEquals(raw)&&valid(raw))
        return rows
    }
    fun activate(c:Context,phone:String,code:String){
        require(phone.matches(Regex("\\+79[0-9]{9}"))&&code.matches(Regex("[A-Z2-7]{20}")))
        val body=JSONObject().put("phone",phone).put("code",code)
        val challenge=JSONObject(String(request("/api/mini/founder/challenge",body),Charsets.UTF_8))
        val challengeId=challenge.getString("challengeId")
        require(challenge.getString("purpose")=="ACTIVATE")
        val proof=MiniLicenseDeviceKey.proof(challenge.getString("accountId"),challengeId,challenge.getString("nonce"),"ACTIVATE",challenge.getLong("expiresAt"))
        val grant=request("/api/mini/founder/activate",body.put("challengeId",challengeId).put("publicSpki",proof.publicSpki).put("signature",proof.signature))
        require(valid(grant))
        val f=file(c);val out=f.startWrite()
        try{out.write(grant);f.finishWrite(out)}catch(e:Exception){f.failWrite(out);throw e}
    }
}
