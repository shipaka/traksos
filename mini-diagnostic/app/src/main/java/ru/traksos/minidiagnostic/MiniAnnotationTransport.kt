package ru.traksos.minidiagnostic

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.URI
import java.security.MessageDigest
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLException

// No generated toString containing the subscription secret.
internal class MiniAnnotationCredential(val accountId:String,internal val key:String)
internal object MiniAnnotationTransportPolicy {
    private val hash=Regex("[0-9a-f]{64}")
    fun uuid(s:String)=runCatching{UUID.fromString(s).toString()==s}.getOrDefault(false)
    fun validCredential(c:MiniAnnotationCredential)=uuid(c.accountId)&&hash.matches(c.key)
    fun origin(raw:String):URI?=runCatching{
        val u=URI(raw)
        require(u.scheme=="https"&&u.host!=null&&u.rawUserInfo==null&&u.rawQuery==null&&
            u.rawFragment==null&&(u.rawPath.isNullOrEmpty()||u.rawPath=="/")&&
            (u.port==-1||u.port in 1..65535))
        URI("https",null,u.host,u.port,null,null,null)
    }.getOrNull()
    fun verifyPhoto(p:MiniAnnotationPhoto,bytes:ByteArray):Boolean{
        if(!uuid(p.id)||p.mediaType !in setOf("image/jpeg","image/png","image/webp")||
            p.sizeBytes !in 1000..MiniAnnotationQueue.MAX_PHOTO_BYTES||bytes.size!=p.sizeBytes||
            !hash.matches(p.sha256))return false
        val digest=MessageDigest.getInstance("SHA-256").digest(bytes)
            .joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0')}
        return digest==p.sha256
    }
    fun classify(status:Int,expectedId:String,ack:String?,error:String?):MiniAnnotationReply =
        when {
            status==200 && uuid(expectedId)&&ack==expectedId -> MiniAnnotationReply.Accepted(expectedId)
            status==408||status==425||status==429||status in 500..599 -> MiniAnnotationReply.Retry
            status in listOf(401,403,404) -> MiniAnnotationReply.Rejected(MiniAnnotationBlock.ACCESS)
            status in listOf(400,413,415,422) -> MiniAnnotationReply.Rejected(MiniAnnotationBlock.INVALID)
            status==409&&error=="mini_annotation_conflict" -> MiniAnnotationReply.Rejected(MiniAnnotationBlock.CONFLICT)
            status==409&&error=="mini_annotation_capacity" -> MiniAnnotationReply.Rejected(MiniAnnotationBlock.CAPACITY)
            else -> MiniAnnotationReply.Rejected(MiniAnnotationBlock.UNEXPECTED)
        }
}
internal class MiniAnnotationTransport(baseUrl:String=BuildConfig.MINI_API_URL) {
    private val origin=MiniAnnotationTransportPolicy.origin(baseUrl)
    private data class Response(val status:Int,val json:JSONObject?)
    private class ProtocolFailure:Exception()
    private fun request(path:String,credential:MiniAnnotationCredential,body:JSONObject?=null,maxResponse:Int=4096):Response{
        val base=origin?:throw ProtocolFailure()
        val conn=base.resolve(path).toURL().openConnection() as HttpsURLConnection
        try{
            conn.instanceFollowRedirects=false
            conn.connectTimeout=10_000;conn.readTimeout=15_000
            conn.useCaches=false
            conn.setRequestProperty("Accept","application/json")
            conn.setRequestProperty("Cache-Control","no-store")
            conn.setRequestProperty("X-Mini-Subscription-Key",credential.key)
            if(body!=null){
                conn.requestMethod="POST";conn.doOutput=true
                conn.setRequestProperty("Content-Type","application/json; charset=utf-8")
                val bytes=body.toString().toByteArray(Charsets.UTF_8)
                try{
                    if(bytes.size>900_000)throw ProtocolFailure()
                    conn.setFixedLengthStreamingMode(bytes.size)
                    conn.outputStream.use{it.write(bytes)}
                }finally{bytes.fill(0)}
            }
            val status=conn.responseCode
            // No redirect, no arbitrary error HTML, no response body logging.
            if(status!=200&&status!=409)return Response(status,null)
            val media=conn.contentType?.substringBefore(';')?.trim()
            if(!"application/json".equals(media,true))throw ProtocolFailure()
            val stream=if(status==200)conn.inputStream else conn.errorStream
            if(stream==null)throw ProtocolFailure()
            val json=stream.use{
                val out=ByteArrayOutputStream();val b=ByteArray(512)
                while(true){
                    val n=it.read(b);if(n<0)break
                    if(n==0||out.size()+n>maxResponse)throw ProtocolFailure()
                    out.write(b,0,n)
                }
                try{JSONObject(out.toString("UTF-8"))}catch(_:Exception){throw ProtocolFailure()}
            }
            return Response(status,json)
        }finally{conn.disconnect()}
    }
    // Explicit, read-only reconciliation using the independently authorized
    // history route. No credentials in URL, no cached or redirected response.
    fun readHistory(credential:MiniAnnotationCredential,reportId:String,
        stillCurrent:()->Boolean):MiniServerAnnotationHistory?{
        if(origin==null||!MiniAnnotationTransportPolicy.validCredential(credential)||
            !MiniAnnotationTransportPolicy.uuid(reportId))return null
        return try{
            if(!stillCurrent())return null
            val info=request("/api/mini/subscription",credential)
            if(info.status!=200||info.json?.opt("active")!=true||
                info.json?.opt("accountId")!=credential.accountId||!stillCurrent())return null
            val response=request("/api/mini/private-reports/$reportId/annotations",credential,maxResponse=4_000_000)
            if(response.status!=200||!stillCurrent())return null
            val root=response.json?:return null
            fun keys(o:JSONObject)=o.keys().asSequence().toSet()
            fun instant(v:Any?):Long?=when(v){is Int->v.toLong();is Long->v;else->null}
            if(keys(root)!=setOf("reportId","items")||root.opt("reportId")!=reportId)return null
            val rows=root.optJSONArray("items")?:return null
            if(rows.length()>MiniAnnotationHistoryReconcile.MAX_ITEMS)return null
            val items=ArrayList<MiniServerAnnotation>(rows.length())
            for(i in 0 until rows.length()){
                val e=rows.optJSONObject(i)?:return null
                val required=setOf("operationId","observedAt","acceptedAt","photos")
                if(keys(e)!=required&&keys(e)!=required+"comment")return null
                val op=e.opt("operationId") as? String?:return null
                val observed=instant(e.opt("observedAt"))?:return null
                val accepted=instant(e.opt("acceptedAt"))?:return null
                val comment=if(e.has("comment"))e.opt("comment") as? String?:return null else null
                val photos=e.optJSONArray("photos")?:return null
                if(photos.length()>5)return null
                val refs=ArrayList<MiniServerPhoto>(photos.length())
                for(j in 0 until photos.length()){
                    val photo=photos.optJSONObject(j)?:return null
                    if(keys(photo)!=setOf("photoId","status"))return null
                    refs.add(MiniServerPhoto(photo.opt("photoId") as? String?:return null,
                        photo.opt("status") as? String?:return null))
                }
                items.add(MiniServerAnnotation(op,observed,accepted,comment,refs))
            }
            MiniServerAnnotationHistory(reportId,items).takeIf{stillCurrent()&&MiniAnnotationHistoryReconcile.valid(it)}
        }catch(_:Exception){null}
    }
    // Caller must hold a shared credential lifecycle lease for the attempt.
    // The callback is an extra stale-session fence, not a substitute for that lease.
    fun send(credential:MiniAnnotationCredential,command:MiniAnnotationNext,
        photoBytes:ByteArray?,stillCurrent:()->Boolean):MiniAnnotationReply{
        fun reject(reason:MiniAnnotationBlock)=MiniAnnotationReply.Rejected(reason)
        if(origin==null||!MiniAnnotationTransportPolicy.validCredential(credential))
            return reject(MiniAnnotationBlock.ACCESS)
        val reportId:String;val expected:String;val ackKey:String;val path:String;val body:JSONObject
        try{
            if(!stillCurrent())return MiniAnnotationReply.Retry
            when(command){
                is MiniAnnotationNext.Upload->{
                    if(command.accountId!=credential.accountId||
                        !MiniAnnotationTransportPolicy.uuid(command.reportId)||
                        !MiniAnnotationTransportPolicy.uuid(command.operationId))
                        return reject(MiniAnnotationBlock.ACCESS)
                    if(photoBytes==null||!MiniAnnotationTransportPolicy.verifyPhoto(command.photo,photoBytes))
                        return reject(MiniAnnotationBlock.LOCAL_FILE)
                    reportId=command.reportId;expected=command.photo.id;ackKey="photoId"
                    path="/api/mini/private-reports/$reportId/annotation-photos"
                    body=JSONObject().put("photoId",expected).put("mediaType",command.photo.mediaType)
                        .put("base64",android.util.Base64.encodeToString(photoBytes,android.util.Base64.NO_WRAP))
                }
                is MiniAnnotationNext.Append->{
                    val d=command.draft
                    if(d.accountId!=credential.accountId)return reject(MiniAnnotationBlock.ACCESS)
                    if(!MiniAnnotationQueue.validState(MiniAnnotationQueueState(listOf(MiniAnnotationPending(d)))))
                        return reject(MiniAnnotationBlock.INVALID)
                    reportId=d.reportId;expected=d.operationId;ackKey="operationId"
                    path="/api/mini/private-reports/$reportId/annotations"
                    body=JSONObject().put("reportId",reportId).put("operationId",expected)
                        .put("observedAt",d.observedAt).put("photoIds",JSONArray(d.photos.map{it.id}))
                    d.comment?.let{body.put("comment",it)}
                }
                else->return reject(MiniAnnotationBlock.INVALID)
            }
            // Existing endpoint returns server-confirmed active account.
            val info=request("/api/mini/subscription",credential)
            if(info.status!=200)return MiniAnnotationTransportPolicy.classify(info.status,expected,null,null)
            if(info.json?.opt("active")!=true||info.json?.opt("accountId")!=credential.accountId)
                return reject(MiniAnnotationBlock.ACCESS)
            if(!stillCurrent())return MiniAnnotationReply.Retry
            val response=request(path,credential,body)
            if(!stillCurrent())return MiniAnnotationReply.Retry
            val json=response.json
            val ack=if(json!=null&&json.length()==1)json.opt(ackKey) as? String else null
            return MiniAnnotationTransportPolicy.classify(response.status,expected,ack,json?.opt("error") as? String)
        }catch(_:SSLException){return reject(MiniAnnotationBlock.UNEXPECTED)}
        catch(_:IOException){return MiniAnnotationReply.Retry}
        catch(_:Exception){return reject(MiniAnnotationBlock.UNEXPECTED)}
    }
}
