package ru.traksos.minidiagnostic

import android.content.Context
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.HttpURLConnection
import java.net.URL

// Signed research-only package. Read-only, separate from bundled DTCs and history.
// The package is never executed, and never authorizes commands or replaces compiled references.
internal data class MiniRepairDownloaded(val release:MiniRepairRelease,val rows:org.json.JSONArray)
internal object MiniRepairDownload {
    private val lock=Any()
    private const val MAGIC=0x4d525032
    fun enabled()=BuildConfig.MINI_PILOT_BUILD&&BuildConfig.MINI_API_URL.startsWith("https://")&&BuildConfig.MINI_REPAIR_PUBLIC_KEY.isNotEmpty()
    private fun file(c:Context)=AtomicFile(File(c.noBackupFilesDir,"mini-repair-pilot-v2.bin"))
    private fun decode(s:String)=Base64.decode(s,Base64.DEFAULT)
    private fun release(o:JSONObject):MiniRepairRelease {
        require(o.opt("available")==true&&o.optString("channel")=="pilot-research")
        val version=o.opt("version") as? Int?:error("version")
        val size=o.opt("size") as? Int?:error("size")
        return MiniRepairRelease(version,size,o.getString("sha256"),o.getString("signature")).also{require(MiniRepairPackageProtocol.valid(it))}
    }
    private fun validate(r:MiniRepairRelease,bytes:ByteArray):MiniRepairDownloaded{
        require(MiniRepairPackageProtocol.verify(r,bytes,decode(BuildConfig.MINI_REPAIR_PUBLIC_KEY),decode(r.signature)))
        val o=JSONObject(String(bytes,Charsets.UTF_8))
        require(o.optInt("schema")==2&&o.optString("publication")=="research_only")
        val rows=o.getJSONArray("rows")
        require(rows.length() in 1..100000&&o.optInt("rowCount")==rows.length())
        var previous:Triple<String,String,String>?=null
        for(i in 0 until rows.length()){
            val row=rows.getJSONObject(i)
            val family=row.getString("family");val format=row.getString("format");val code=row.getString("code")
            require(family.matches(Regex("(vendor|bulletin|trailer|auxiliary):[A-Z0-9_]+"))&&family.length<=128)
            require(format.matches(Regex("[a-z0-9_]{1,64}"))&&code.length in 1..64&&code==code.trim()&&code.none{it.isISOControl()})
            val current=Triple(family,format,code)
            previous?.let{require(compareValuesBy(it,current,{v->v.first},{v->v.second},{v->v.third})<0)}
            previous=current
            require(row.getString("description").length in 1..8192&&row.getString("scope").length in 1..8192)
            require(MiniRepairLocal.validUrl(row.getString("source"))&&row.has("repair"))
            if(!row.isNull("repair")){
                require(format !in MiniRepairKey.partial&&family!="bulletin:MAN_FFR_DISPLAY_TYPE")
                val h=row.getJSONObject("repair")
                require(h.getString("location").length in 1..8192&&h.getString("scope").length in 1..8192)
                for(field in listOf("checks","measurements")){
                    val a=h.getJSONArray(field);require(a.length() in (if(field=="checks")1 else 0)..32)
                    for(j in 0 until a.length())require(a.getString(j).length in 1..4096)
                }
                require(h.opt("originalPageReviewed") is Boolean)
                require(h.isNull("wiring")||h.getString("wiring").length in 1..8192)
                val materials=h.getJSONArray("materials")
                require(materials.length()<=16)
                val urls=mutableSetOf<String>()
                for(j in 0 until materials.length()){
                    val item=materials.getJSONObject(j);val url=item.getString("url")
                    require(item.getString("title").length in 1..512&&MiniRepairLocal.validUrl(url)&&urls.add(url))
                }
            }
        }
        return MiniRepairDownloaded(r,rows)
    }
    fun read(c:Context):MiniRepairDownloaded?=synchronized(lock){
        if(!enabled())return@synchronized null
        runCatching{
            DataInputStream(file(c).openRead()).use{input->
                require(input.readInt()==MAGIC)
                val version=input.readInt();val size=input.readInt()
                require(size in 1..MiniRepairPackageProtocol.MAX)
                val r=MiniRepairRelease(version,size,input.readUTF(),input.readUTF())
                require(MiniRepairPackageProtocol.valid(r))
                val bytes=ByteArray(size);input.readFully(bytes);require(input.read()==-1)
                validate(r,bytes)
            }
        }.getOrNull()
    }
    private fun fetch(path:String,key:String,limit:Int):ByteArray{
        val conn=URL(BuildConfig.MINI_API_URL+path).openConnection() as HttpURLConnection
        try{
            conn.instanceFollowRedirects=false;conn.connectTimeout=10000;conn.readTimeout=15000
            conn.setRequestProperty("X-Mini-Repair-Key",key)
            require(conn.responseCode==200)
            return conn.inputStream.use{stream->
                val out=java.io.ByteArrayOutputStream();val b=ByteArray(8192)
                while(true){val n=stream.read(b);if(n<0)break;require(n>0&&out.size()+n<=limit);out.write(b,0,n)}
                out.toByteArray()
            }
        }finally{conn.disconnect()}
    }
    fun update(c:Context,key:String,mayContinue:()->Boolean={true}):String=synchronized(lock){
        require(enabled()&&key.matches(Regex("[a-f0-9]{64}"))&&mayContinue())
        val metadata=JSONObject(String(fetch("/api/mini/pilot-repair/manifest",key,8192),Charsets.UTF_8))
        if(metadata.opt("available")==false)return@synchronized "Пакет ещё не опубликован"
        val r=release(metadata)
        val current=read(c)
        if(!MiniRepairPackageProtocol.accepts(current?.release?.version?:0,r.version))
            return@synchronized "Установленная версия не старее предложенной"
        require(mayContinue())
        val bytes=fetch("/api/mini/pilot-repair/package?version="+r.version,key,r.size)
        val verified=validate(r,bytes)
        require(mayContinue())
        val target=file(c);val raw=target.startWrite()
        try{
            val out=DataOutputStream(raw)
            out.writeInt(MAGIC);out.writeInt(r.version);out.writeInt(r.size);out.writeUTF(r.sha256);out.writeUTF(r.signature);out.write(bytes);out.flush()
            require(mayContinue())
            target.finishWrite(raw)
        }catch(e:Exception){target.failWrite(raw);throw e}
        "Установлена база "+verified.release.version+" · "+verified.rows.length()+" записей"
    }
}
