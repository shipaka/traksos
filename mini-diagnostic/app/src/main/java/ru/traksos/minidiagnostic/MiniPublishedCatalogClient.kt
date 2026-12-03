package ru.traksos.minidiagnostic

import android.content.Context
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.URI
import javax.net.ssl.HttpsURLConnection

object MiniCatalogueDownloadPolicy {
    const val MIME="application/vnd.traksos.dtc"
    private const val ROUTE="/api/mini/published-catalog"
    fun endpoint(origin:String):URI {
        val u=URI(origin)
        require(u.scheme=="https"&&u.host!=null&&u.userInfo==null&&u.query==null&&u.fragment==null&&
            (u.path.isNullOrEmpty()||u.path=="/")&&u.port in -1..65535)
        return u.resolve(ROUTE)
    }
    fun validToken(token:String)=token.length in 1..4096&&token.all{it.code in 33..126}
    fun readBounded(input:InputStream,declared:Long,check:()->Unit={}):ByteArray {
        require(declared==-1L||declared in 1..MiniPublishedCatalogCodec.MAX_BYTES.toLong())
        val out=ByteArrayOutputStream()
        val buffer=ByteArray(8192)
        while(true){
            check()
            val n=input.read(buffer)
            if(n<0)break
            require(n>0&&out.size()+n<=MiniPublishedCatalogCodec.MAX_BYTES)
            out.write(buffer,0,n)
        }
        check()
        require(out.size()>0&&(declared==-1L||declared==out.size().toLong()))
        return out.toByteArray()
    }
}

// Call on a worker thread only, with an authenticated, in-memory account token.
// Never use the research upload credential or send vehicle details to this endpoint.
class MiniPublishedCatalogClient(context:Context,origin:String,trustedSpki:ByteArray){
    private val url=MiniCatalogueDownloadPolicy.endpoint(origin).toURL()
    private val store=MiniPublishedCatalogStore(context,trustedSpki)
    fun current():MiniPublishedCatalog?=store.current(System.currentTimeMillis()/1000)
    fun refresh(accountToken:String):MiniPublishedCatalog {
        require(MiniCatalogueDownloadPolicy.validToken(accountToken))
        val conn=url.openConnection() as HttpsURLConnection
        val started=System.nanoTime()
        fun deadline(){require(System.nanoTime()-started<60_000_000_000L){"Catalogue download timed out"}}
        try{
            conn.instanceFollowRedirects=false
            conn.connectTimeout=10000;conn.readTimeout=10000
            conn.useCaches=false
            conn.requestMethod="GET"
            conn.setRequestProperty("Authorization","Bearer "+accountToken)
            conn.setRequestProperty("Accept",MiniCatalogueDownloadPolicy.MIME)
            conn.setRequestProperty("Accept-Encoding","identity")
            require(conn.responseCode==200){"Catalogue download unavailable"}
            require(conn.contentType?.substringBefore(';')?.trim()==MiniCatalogueDownloadPolicy.MIME)
            require(conn.contentEncoding==null||conn.contentEncoding.equals("identity",true))
            val size=conn.getHeaderField("Content-Length")?.toLongOrNull()?:-1L
            val bytes=conn.inputStream.use{MiniCatalogueDownloadPolicy.readBounded(it,size,::deadline)}
            deadline()
            return store.install(bytes,System.currentTimeMillis()/1000)
        }finally{conn.disconnect()}
    }
}
