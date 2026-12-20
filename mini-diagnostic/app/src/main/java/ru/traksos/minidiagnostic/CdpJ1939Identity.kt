package ru.traksos.minidiagnostic

/**
 * Experimental contextual CDP response to standard read-only PGNs.
 * A response is not authenticated ECU identity, nor a route authorization.
 * Serial and unit fields are deliberately omitted from derived report rows.
 */
internal object CdpJ1939Identity {
    private val byte = Regex("[0-9A-Fa-f]{2}")
    private const val MAX_PAYLOAD=1785
    private val pgNs=setOf(64965,65259,65242)

    // FF after the final delimiter can be transport padding; no interior
    // non-printable bytes, guessed charset, missing delimiter or field count.
    private fun fields(bytes:List<Int>,count:Int,maxLength:Int):List<String>? {
        val body=bytes.dropLastWhile{it==255}
        if(body.isEmpty() || body.last()!=42 || body.any{it !in 32..126})return null
        val text=body.map{it.toChar()}.joinToString("")
        val parts=text.dropLast(1).split('*')
        if(parts.size!=count || parts.any{it.length>maxLength})return null
        return parts
    }

    private fun describe(pgn:Int,payload:List<Int>):String? {
        fun value(s:String)=s.ifBlank{"не указано"}
        return when(pgn) {
            64965 -> {
                val f=fields(payload,5,200)?:return null
                "Артикул "+value(f[0])+" · Тип "+value(f[3])+" · Производитель "+value(f[4])+
                    " · Серийный номер и место установки скрыты"
            }
            65259 -> {
                // Older standard has four fields. Some newer devices expose
                // another field; preserve only the first two, never infer it.
                val f=fields(payload,4,200)?:fields(payload,5,200)?:return null
                if(f[0].length>5)return null
                "Марка компонента "+value(f[0])+" · Модель "+value(f[1])+" · Остальные идентификаторы скрыты"
            }
            65242 -> {
                val count=payload.firstOrNull()?.takeIf{it in 1..32}?:return null
                val f=fields(payload.drop(1),count,200)?:return null
                // The order/meaning of software fields is vendor-defined.
                // No owner/serial/free text in the derived report; raw RX
                // remains available in the user's private local journal.
                "Полей ПО "+f.size+" · непустых "+f.count{it.isNotBlank()}+
                    " · значения в исходном RX журнала"
            }
            else -> null
        }
    }

    fun decode(pgn:Int,raw:String,sources:Set<Int>):List<String>? {
        if(pgn !in pgNs || sources.isEmpty() || sources.any{it !in 0..253} ||
            raw.length !in 1..16384 || raw.any{it.code !in 32..126})return null
        val parts=raw.split('&',limit=65)
        if(parts.size>64)return null
        val seen=mutableSetOf<Int>()
        val rows=mutableListOf<String>()
        val other=mutableListOf<Int>()
        var missing=0
        for(segment in parts){
            val part=segment.trim()
            if(part=="#"){missing++;continue}
            val tokens=part.removeSuffix("#").trimEnd().split(Regex(" +"),limit=MAX_PAYLOAD+2)
            if(tokens.size !in 3..MAX_PAYLOAD+1 || tokens.any{!byte.matches(it)})return null
            val values=tokens.map{it.toInt(16)}
            val sa=values.first()
            if(sa !in 0..253 || !seen.add(sa))return null
            val info=describe(pgn,values.drop(1))?:return null
            if(sa !in sources){other.add(sa);continue}
            rows.add("PGN $pgn · SA "+sa.toString(16).uppercase().padStart(2,'0')+" · "+info)
        }
        if(other.isNotEmpty())rows.add("PGN $pgn · источники вне DM1: "+other.joinToString{it.toString(16).uppercase().padStart(2,'0')})
        if(missing>0)rows.add("PGN $pgn · без ответа × $missing")
        if(rows.isEmpty())rows.add("PGN $pgn · нет данных")
        return rows
    }
}
