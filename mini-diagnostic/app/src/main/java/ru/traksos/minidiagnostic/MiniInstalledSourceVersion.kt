package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONObject

// Fingerprint generated at build time for all handwritten main Kotlin sources.
// Not a separate database version, authenticity check or proof of compiled DEX.
internal object MiniInstalledSourceVersion {
    fun fingerprint(context:Context):String?=runCatching{
        val raw=context.assets.open("mini-source-manifest.json").use{stream->
            val out=java.io.ByteArrayOutputStream()
            val buffer=ByteArray(4096)
            while(true){
                val n=stream.read(buffer)
                if(n<0)break
                require(n>0&&out.size()+n<=1000000)
                out.write(buffer,0,n)
            }
            out.toString("UTF-8")
        }
        val manifest=JSONObject(raw)
        require(manifest.getInt("schema")==1&&manifest.getString("scope")=="main-kotlin-sources"&&
            manifest.getString("algorithm")=="SHA-256")
        manifest.getString("bundleSha256").takeIf{it.matches(Regex("[0-9a-f]{64}"))}
    }.getOrNull()
}
