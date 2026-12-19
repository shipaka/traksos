package ru.traksos.minidiagnostic

// Fixed opt-in J1939 PGNs. Contextual replies do not contain a full CAN identifier.
internal enum class ExtraSnapshot(val title:String, val keys:List<Int>) {
    SCANIA("Scania EMS S8 · эксперимент",listOf(0xFF86,0xFF87,0xFF81)),
    STANDARD("Mercedes · стандарт J1939",listOf(65271,65253,65269));

    fun request(pgn:Int):String {
        require(pgn in keys)
        return "*608V00_"+pgn.toString(16).uppercase().chunked(2).joinToString("_")
    }
    fun permits(cmd:String)=keys.any{request(it)==cmd}

    fun decode(pgn:Int,raw:String,sources:Set<Int>):List<String>? {
        if(pgn !in keys || raw.length !in 1..16384 || raw.any{it.code !in 32..126}) return null
        val parts=raw.split('&')
        if(parts.size>64) return null
        val rows=mutableListOf<String>()
        val seen=mutableSetOf<Int>()
        for(segment in parts){
            val part=segment.trim()
            if(part=="#")continue
            val f=part.removeSuffix("#").trimEnd().split(Regex(" +"))
            if(f.size!=9 || f.any{!it.matches(Regex("[A-Fa-f0-9]{2}"))})return null
            val source=f.first().toInt(16)
            if(source>253 || !seen.add(source))return null
            if(source !in sources || (this==SCANIA && source!=0)) continue
            val hex=f.drop(1).joinToString(" ").uppercase()
            val label="PGN "+pgn.toString(16).uppercase()+" · SA "+f.first()+" · "
            if(this==SCANIA){
                val id=when(pgn){0xFF86->"18FF8600";0xFF87->"18FF8700";else->"0CFF8100"}
                val result=BrandParameterCalc.decode("EMS S8 · "+id,hex)
                rows.add(label+result.replace("\n"," · "))
            }else{
                val bytes=f.drop(1).map{it.toInt(16).toByte()}.toByteArray()
                val obs=MiniJ1939Parameters.decode((pgn shl 8) or source,true,bytes,source) ?: return null
                for((id,value) in obs.values){
                    val field=when(id){
                        "battery_potential"->"Напряжение АКБ" to "В"
                        "ecu_voltage"->"Питание ЭБУ" to "В"
                        "engine_total_hours"->"Наработка" to "ч"
                        "ambient_air_temp"->"Наружный воздух" to "°C"
                        "barometric"->"Атмосферное давление" to "кПа"
                        else->continue
                    }
                    val v=if(value==null) "недоступно" else java.text.DecimalFormat("0.###").format(value)+" "+field.second
                    rows.add(label+field.first+" · "+v)
                }
            }
        }
        return rows.ifEmpty{listOf("PGN "+pgn.toString(16).uppercase()+" · нет данных от ожидаемого источника")}
    }
}
