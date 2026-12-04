package ru.traksos.minidiagnostic

import org.json.JSONArray
import org.json.JSONObject

// Structured evidence from an existing, complete imported DM payload.
// The declared capture origin is not an authenticated adapter identity.
// Do not derive identity or occurrence dates from a generic part or SA.
data class MiniImportedDmEvidence(val dm:TruckDm){
    companion object {
        fun parse(format:AutocomRecordedFormat,input:String,source:String):MiniImportedDmEvidence?{
            val pgn=when(format){
                AutocomRecordedFormat.J1939_DM1 -> 65226
                AutocomRecordedFormat.J1939_DM2 -> 65227
                else -> return null
            }
            if(input.length>TruckOfflineReview.MAX_INPUT)return null
            val sa=source.trim().toIntOrNull()?.takeIf{it in 0..253}?:return null
            val raw=input.trim()
            val hex=if(raw.any(Char::isWhitespace)){
                val tokens=raw.split(Regex("\\s+"))
                if(tokens.any{it.length!=2})return null
                tokens.joinToString("")
            }else raw
            if(hex.length !in 12..3570 || hex.length%2!=0 || !hex.matches(Regex("[0-9A-Fa-f]+")))return null
            val dm=TruckJ1939.decode(pgn,sa,hex.chunked(2).map{it.toInt(16).toByte()}.toByteArray())?:return null
            return MiniImportedDmEvidence(dm)
        }
    }
    fun payload(at:Long,origin:MiniCaptureOrigin,block:String,part:String):JSONObject?{
        if(at !in 0L..4102444800000L)return null
        // Legacy SPN conversion or too many records make this a partial structured view.
        val known=dm.codes.filter{it.spn!=null}.distinctBy{it.spn to it.fmi}
        val status=if(dm.kind==TruckDmKind.ACTIVE)"ACTIVE" else "STORED"
        val faults=JSONArray()
        known.take(256).forEach{c->
            val row=JSONObject().put("code",JSONObject().put("format","J1939").put("spn",c.spn!!).put("fmi",c.fmi))
                .put("status",status)
            c.occurrence?.let{row.put("ecuOccurrence",it)}
            faults.put(row)
        }
        val clean:(String)->String={v->v.trim().filterNot{it.isISOControl()}.take(120)}
        val ecu=JSONObject().put("system",clean(block).ifBlank{"Неизвестный блок"})
            .put("protocol","J1939").put("address","SA "+dm.sourceAddress)
        clean(part).takeIf{it.isNotBlank()}?.let{ecu.put("part",it)}
        // No firmware/serial from the current socket: import may be from another adapter.
        val adapter=JSONObject().put("model",when(origin){
            MiniCaptureOrigin.AUTOCOM -> "Autocom (заявленный источник)"
            MiniCaptureOrigin.TRAKSOS -> "TrakSOS (заявленный источник)"
            else -> "Неизвестный адаптер"
        })
        val event=JSONObject().put("kind","READ").put("at",at)
            .put("result",if(known.size==dm.codes.size && known.size<=256)"COMPLETE" else "PARTIAL")
            .put("scope",status).put("faults",faults)
        return JSONObject().put("version",1).put("source","MANUAL_IMPORT")
            .put("adapter",adapter).put("ecu",ecu).put("events",JSONArray().put(event))
    }
}
