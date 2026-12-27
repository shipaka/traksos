package ru.traksos.minidiagnostic

/**
 * Read-only DM19/DM5/DM21/DM26 in the existing contextual CDP grammar. The PGN
 * comes from the requested group; a source byte is not a verified ECU identity.
 * No frame assembly, request construction, route selection or hardware I/O.
 *
 * DM19: SAE J1939-73 Sep 2006, 5.7.19.1, official UNECE copy p. 76:
 * https://unece.org/fileadmin/DAM/trans/doc/2006/wp29/WP29-140-06e.pdf
 * Unavailable pair: AUTOSAR R22-11 J1939Dcm, SWS_J1939Dcm_00210, p. 34.
 * DM5/21/26 layouts and compliance labels cross-checked against ETI j1939-84,
 * commit 0713c31ac6cc99b9202faad5f8205476bc254cef, DM5DiagnosticReadinessPacket,
 * DiagnosticReadinessPacket, CompositeSystem, DM21DiagnosticReadinessPacket
 * and DM26TripDiagnosticReadinessPacket. Numeric ranges and units:
 * CARB 2019 HD I/M draft OBD specification tables, pp. 3, 5-6 (format only).
 */
internal object CdpJ1939DiagnosticInfo {
    private const val DM19=54016
    private const val DM5=65230
    private const val DM21=49408
    private const val DM26=64952
    private val supportedPgns=setOf(DM19,DM5,DM21,DM26)
    private const val MAX_PAYLOAD=1785
    private val byte=Regex("[0-9A-Fa-f]{2}")
    private val spaces=Regex(" +")
    private fun hex(value:Int)=value.toString(16).uppercase().padStart(2,'0')

    private data class Monitor(val title:String,val supportByte:Int,val supportBit:Int,
        val incompleteByte:Int,val incompleteBit:Int)

    // Zero-based payload indexes and bit positions. Other bits are not monitors
    // in the checked layout and must not be assigned a guessed readiness state.
    private val monitors=listOf(
        Monitor("пропуски воспламенения",3,0,3,4),
        Monitor("топливная система",3,1,3,5),
        Monitor("комплексная проверка компонентов",3,2,3,6),
        Monitor("катализатор",4,0,6,0),
        Monitor("подогреваемый катализатор",4,1,6,1),
        Monitor("улавливание паров топлива",4,2,6,2),
        Monitor("вторичный воздух",4,3,6,3),
        Monitor("хладагент кондиционера",4,4,6,4),
        Monitor("датчик выхлопа",4,5,6,5),
        Monitor("подогрев датчика выхлопа",4,6,6,6),
        Monitor("EGR/VVT",4,7,6,7),
        Monitor("холодный запуск",5,0,7,0),
        Monitor("давление наддува",5,1,7,1),
        Monitor("сажевый фильтр DPF",5,2,7,2),
        Monitor("катализатор/накопитель NOx",5,3,7,3),
        Monitor("катализатор NMHC",5,4,7,4)
    )
    private val compliance=mapOf(
        14 to "Euro IV B1",15 to "Euro V B2",16 to "Euro EEC C (газ)",
        17 to "EMD",18 to "EMD+",19 to "HD OBD P",20 to "HD OBD",
        21 to "WWH OBD",23 to "HD EOBD",26 to "Euro VI",
        34 to "OBD / OBD II / HD OBD",35 to "OBD / OBD II / HD OBD P"
    )

    private fun calibration(payload:List<Int>):List<String>? {
        // The assembled payload has no count prefix. Never trim FF bytes to
        // manufacture a complete record or combine different sources.
        if(payload.isEmpty() || payload.size%20!=0)return null
        val rows=mutableListOf<String>()
        for((index,record) in payload.chunked(20).withIndex()){
            // CVN uses the full unsigned 32-bit range, including FFFFFFFF.
            // Display all four bytes without a signed-Int conversion or a
            // generic numeric-SPN unavailable/error range.
            val cvn=record.take(4).asReversed().joinToString(""){hex(it)}
            val id=record.drop(4)
            val prefix="Калибровка "+(index+1)+" · "
            if(id.all{it==255}){
                rows.add(prefix+if(record.take(4).all{it==0})
                    "недоступна · CAL ID не передан · CVN 0x"+cvn
                    else "CAL ID недоступен · CVN 0x"+cvn+" · калибровка не идентифицирована")
                continue
            }
            val end=id.indexOf(0).let{if(it<0)id.size else it}
            if(id.take(end).any{it !in 32..126} || id.drop(end).any{it!=0})return null
            val name=id.take(end).map{it.toChar()}.joinToString("")
            val label=if(name.isBlank())"CAL ID не указан" else "CAL ID «"+name+"»"
            rows.add(prefix+label+" · CVN 0x"+cvn)
        }
        return rows
    }

    private fun count(value:Int):String=when(value){
        in 0..250 -> value.toString()
        254 -> "ошибка данных (0xFE)"
        255 -> "недоступно (0xFF)"
        else -> "не определено (0x"+hex(value)+")"
    }

    private fun quantity(payload:List<Int>,offset:Int,unit:String):String {
        val value=payload[offset]+(payload[offset+1] shl 8)
        val encoded="0x"+hex(payload[offset+1])+hex(payload[offset])
        // The entire high-byte ranges are special. A low FF byte on its own
        // is an ordinary value, e.g. FF 00 is 255, not unavailable.
        return when(value){
            in 0..64255 -> "$value $unit"
            in 65024..65279 -> "ошибка данных ($encoded)"
            in 65280..65535 -> "недоступно ($encoded)"
            else -> "не определено ($encoded)"
        }
    }

    private fun unassignedMonitorBits(payload:List<Int>):String? {
        val unassigned=listOf(3 to (payload[3] and 0x88),5 to (payload[5] and 0xE0),
            7 to (payload[7] and 0xE0)).filter{it.second!=0}
        return if(unassigned.isEmpty())null else "Неинтерпретированные биты: "+unassigned.joinToString(" · "){
            "B"+(it.first+1)+" 0x"+hex(it.second)
        }
    }

    private fun readiness(payload:List<Int>):List<String>? {
        if(payload.size!=8)return null
        val code=payload[2]
        val description=compliance[code] ?: when(code){
            5 -> "не OBD"
            254 -> "ошибка данных"
            255 -> "недоступно"
            else -> "значение не интерпретировано"
        }
        val rows=mutableListOf(
            "Счётчики DTC данного ЭБУ · активных: "+count(payload[0])+
                " · ранее активных: "+count(payload[1])+" · это не списки DTC",
            "Код соответствия OBD 0x"+hex(code)+" · сообщено ЭБУ: "+description
        )
        if(code !in compliance){
            // A zero status bit cannot establish readiness when the applicable
            // OBD interpretation is absent, unavailable, erroneous or unknown.
            rows.add("Готовность мониторов не интерпретируется для этого кода соответствия")
            rows.add("Исходные байты мониторов: "+(3..7).joinToString(" · "){
                "B"+(it+1)+" 0x"+hex(payload[it])
            })
            return rows
        }
        for(monitor in monitors){
            val supported=(payload[monitor.supportByte] and (1 shl monitor.supportBit))!=0
            val incomplete=(payload[monitor.incompleteByte] and (1 shl monitor.incompleteBit))!=0
            val status=when{
                !supported -> "не поддерживается · готовность не оценивается"
                incomplete -> "поддерживается · не завершён"
                else -> "поддерживается · завершён"
            }
            rows.add("Монитор: "+monitor.title+" · "+status)
        }
        unassignedMonitorBits(payload)?.let(rows::add)
        rows.add("Завершение монитора не подтверждает исправность системы")
        return rows
    }

    private fun milCounters(payload:List<Int>):List<String>? {
        if(payload.size!=8)return null
        return listOf(
            "Пробег с включённой MIL: "+quantity(payload,0,"км"),
            "Пробег после очистки DTC: "+quantity(payload,2,"км"),
            "Работа двигателя с включённой MIL: "+quantity(payload,4,"мин"),
            "Работа двигателя после очистки DTC: "+quantity(payload,6,"мин"),
            "Счётчики данного ЭБУ не устанавливают календарную дату или результат очистки DTC"
        )
    }

    private fun tripReadiness(payload:List<Int>):List<String>? {
        if(payload.size!=8)return null
        val rows=mutableListOf(
            "Время после запуска двигателя: "+quantity(payload,0,"с"),
            "Прогревы после очистки DTC: "+count(payload[2])
        )
        // DM26 has no OBD compliance byte. B3 is a count and cannot gate the
        // masks. The DM5 support positions mean enabled for THIS cycle here.
        for(monitor in monitors){
            val enabled=(payload[monitor.supportByte] and (1 shl monitor.supportBit))!=0
            val incomplete=(payload[monitor.incompleteByte] and (1 shl monitor.incompleteBit))!=0
            val enable=if(enabled)"включён в текущем цикле" else "не включён в текущем цикле"
            val status=when{
                incomplete -> "не завершён"
                enabled -> "ЭБУ сообщает о завершении"
                else -> "завершён или не поддерживается, готовность не подтверждена"
            }
            rows.add("Монитор: "+monitor.title+" · "+enable+" · "+status)
        }
        unassignedMonitorBits(payload)?.let(rows::add)
        rows.add("Состояния относятся к текущему циклу данного ЭБУ. Сообщение о завершении не подтверждает исправность системы")
        return rows
    }

    fun decode(pgn:Int,raw:String,sources:Set<Int>):List<String>? {
        if(pgn !in supportedPgns || sources.isEmpty() || sources.any{it !in 0..253} ||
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
            val tokens=part.removeSuffix("#").trimEnd().split(spaces,limit=MAX_PAYLOAD+2)
            if(tokens.size !in 2..MAX_PAYLOAD+1 || tokens.any{!byte.matches(it)})return null
            val values=tokens.map{it.toInt(16)}
            val sa=values.first()
            if(sa !in 0..253 || !seen.add(sa))return null
            val payload=values.drop(1)
            // Validate every segment before returning anything, including
            // unassociated sources. A later bad segment invalidates the reply.
            val info=when(pgn){
                DM19 -> calibration(payload)
                DM5 -> readiness(payload)
                DM21 -> milCounters(payload)
                else -> tripReadiness(payload)
            }?:return null
            if(sa !in sources){other.add(sa);continue}
            rows.addAll(info.map{"PGN $pgn · SA "+hex(sa)+" · "+it})
        }
        if(other.isNotEmpty())rows.add("PGN $pgn · источники вне DM1: "+other.joinToString{hex(it)})
        if(missing>0)rows.add("PGN $pgn · без ответа × $missing")
        return rows.ifEmpty{listOf("PGN $pgn · нет данных")}
    }
}
