package ru.traksos.minidiagnostic

import android.content.Context
import org.json.JSONObject
import java.net.URI
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

// The signed package stays separate from live transport and bundled diagnostics.
// Do not merge conflicting nominal values; present a separately attributed supplement.
internal object MiniRepairLocal {
    private val lock=Any()
    private val state=MutableStateFlow<MiniRepairDownloaded?>(null)
    val current=state.asStateFlow()
    fun refresh(c:Context)=synchronized(lock){state.value=MiniRepairDownload.read(c)}
    fun update(c:Context,key:String,mayContinue:()->Boolean={true}):String=synchronized(lock){
        val note=MiniRepairDownload.update(c,key,mayContinue)
        state.value=MiniRepairDownload.read(c)
        note
    }
    fun validUrl(s:String)=runCatching{
        val u=URI(s);s.length<=2048&&u.scheme=="https"&&!u.host.isNullOrBlank()&&u.userInfo==null
    }.getOrDefault(false)
    fun key(row:JSONObject)=MiniRepairKey(row.getString("family"),row.getString("format"),row.getString("code"))
    fun find(data:MiniRepairDownloaded?,key:MiniRepairKey?):JSONObject?{
        if(data==null||key==null||key.format in MiniRepairKey.partial||VolvoSafetyReferenceAudit.restricted(key.family))return null
        var lo=0;var hi=data.rows.length()-1
        while(lo<=hi){
            val mid=lo+(hi-lo)/2
            val row=data.rows.getJSONObject(mid)
            val cmp=MiniRepairKey.compare(key(row),key)
            if(cmp==0)return row
            if(cmp<0)lo=mid+1 else hi=mid-1
        }
        return null
    }
    fun help(row:JSONObject):MiniRepairReference?{
        if(key(row).format in MiniRepairKey.partial||VolvoSafetyReferenceAudit.restricted(key(row).family))return null
        val h=row.optJSONObject("repair")?:return null
        fun strings(field:String)=h.getJSONArray(field).let{a->List(a.length()){i->a.getString(i)}}
        val m=h.getJSONArray("materials")
        val links=List(m.length()){i->m.getJSONObject(i)}.mapNotNull{item->
            val url=item.getString("url")
            if(validUrl(url))MiniRepairMaterial(item.getString("title"),url)else null
        }.distinctBy{it.url}
        return MiniRepairReference(h.getString("scope"),h.getString("location"),strings("checks"),strings("measurements"),
            if(h.isNull("wiring"))null else h.getString("wiring"),links,h.getBoolean("originalPageReviewed"))
    }
}
