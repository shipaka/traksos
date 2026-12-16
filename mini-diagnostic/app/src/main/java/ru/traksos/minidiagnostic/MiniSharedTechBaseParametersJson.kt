package ru.traksos.minidiagnostic

import org.json.JSONObject

internal fun miniSharedParameters(m:JSONObject):List<MiniSharedMaterialParameter>{
    return m.optJSONObject("materialParameters")?.let{block->
            require(block.getString("version")=="r1")
            val rows=block.getJSONArray("rows")
            require(rows.length() in 1..24)
            (0 until rows.length()).map{index->
                val row=rows.getJSONObject(index)
                MiniSharedMaterialParameter(row.getString("label"),row.getString("value"),row.getString("unit"),row.getString("condition"))
            }
        }.orEmpty()
}

internal fun miniSharedOrientationItems(payload:JSONObject):List<MiniSharedOrientation>{
    val items=payload.getJSONArray("items")
    require(items.length()<=32)
    return (0 until items.length()).map{index->
        val row=items.getJSONObject(index)
        MiniSharedOrientation(row.getString("id"),row.getString("version"),row.getString("title"),row.getString("system"))
    }.also{rows->require(rows.map{it.id}.distinct().size==rows.size)}
}
