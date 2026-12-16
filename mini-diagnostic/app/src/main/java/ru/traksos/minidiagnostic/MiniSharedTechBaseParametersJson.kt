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
