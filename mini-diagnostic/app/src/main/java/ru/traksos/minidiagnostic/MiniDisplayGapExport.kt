package ru.traksos.minidiagnostic

import org.json.JSONArray
import org.json.JSONObject

// Explicit local snapshot only: no device ID, timestamps, account or raw data.
internal object MiniDisplayGapExport {
    fun json(rows:List<MiniDisplayGapEntry>):String?{
        if(rows.isEmpty()||rows.size>MiniDisplayGapQueue.LIMIT||
            rows.any{!MiniDisplayGapQueue.valid(it)}||rows.distinctBy{it.key}.size!=rows.size)return null
        val items=JSONArray()
        rows.forEach{r->
            val k=r.key
            items.put(JSONObject().put("group",JSONObject().put("edition",k.edition.name)
                .put("target",k.targetId?:JSONObject.NULL).put("code",k.code).put("status",k.status.name))
                .put("count",r.observations))
        }
        return JSONObject().put("schema",1).put("kind","DISPLAY_REFERENCE_GAPS").put("items",items).toString()
    }
}
