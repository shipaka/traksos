package ru.traksos.minidiagnostic

import java.math.BigDecimal
import java.math.RoundingMode

// SAE J1939-73 JUL2013 $$5.7.4, 5.7.24, 5.7.25. Only complete application payloads.
// No CDP request construction. A freeze frame alone says nothing about current DTC status.
internal object MiniJ1939Freeze {
    const val DM4 = 65229
    const val DM24 = 64950
    const val DM25 = 64951
    fun label(pgn:Int) = when(pgn) {
        DM4 -> "DM4"
        DM24 -> "DM24"
        DM25 -> "DM25"
        else -> null
    }
    data class Field(val spn:Int, val width:Int)
    data class Schema(val fields:List<Field>, val descriptors:Int, val streaming:Int, val tests:Int) {
        val size = fields.sumOf { it.width }
    }
    data class Value(val spn:Int, val raw:List<Int>)
    data class Snapshot(val code:TruckDtc, val values:List<Value>, val note:String?)

    private val fixed = listOf(Field(899,1),Field(102,1),Field(190,2),Field(92,1),Field(110,1),Field(84,2))
    private fun ByteArray.unsigned() = map { it.toInt() and 255 }

    fun schema(payload:ByteArray):Schema? {
        if(payload.size !in 4..1785 || payload.size%4!=0) return null
        val rows=payload.unsigned().chunked(4)
        val fields=mutableListOf<Field>()
        val seen=mutableSetOf<Int>()
        var streaming=0
        var tests=0
        for((index,d) in rows.withIndex()) {
            if(index==1 && rows.size==2 && d.all{it==255}) break // one padded descriptor
            val spn=d[0] or (d[1] shl 8) or ((d[2] and 224) shl 11)
            if(spn !in 1 until 0x7FFFF || !seen.add(spn)) return null
            // Flags are active low. Data length is undefined for SPNs outside DM25.
            if(d[2] and 2 == 0) streaming++
            if(d[2] and 4 == 0) tests++
            if(d[2] and 1 == 0) {
                if(d[3] !in 1..250) return null
                fields.add(Field(spn,d[3]))
            }
        }
        // A single record's one-byte count includes the four DTC bytes.
        return Schema(fields,seen.size,streaming,tests).takeIf { it.size<=251 }
    }

    // null = rejected payload. Only the exact eight-byte no-frame response yields an empty list.
    fun decode(pgn:Int, payload:ByteArray, schema:Schema?=null):List<Snapshot>? {
        if(pgn!=DM4 && pgn!=DM25 || payload.size !in 5..1785) return null
        val b=payload.unsigned()
        if(b==listOf(0,0,0,0,0,255,255,255)) return emptyList()
        val out=mutableListOf<Snapshot>()
        var pos=0
        while(pos<b.size) {
            if(pos>0 && b.size==8 && b.subList(pos,8).all { it==255 }) break
            val length=b[pos++]
            val end=pos+length
            if(length < (if(pgn==DM4) 12 else 5) || end>b.size) return null
            val dtc=J1939DtcRecordBits.decode(b.subList(pos,pos+4)).code ?: return null
            pos+=4
            val fields:List<Field>
            val note:String?
            when {
                pgn==DM4 -> {
                    fields=fixed
                    note=if(length>12) "Дополнительно ${length-12} байт изготовителя" else null
                }
                schema==null -> {
                    fields=emptyList()
                    note="Нет однозначной схемы DM24 для этого адреса"
                }
                schema.size!=length-4 -> {
                    fields=emptyList()
                    note="Длина данных ${length-4} не совпадает с DM24 (${schema.size})"
                }
                else -> {
                    fields=schema.fields
                    note=null
                }
            }
            val values=fields.map { field ->
                val v=Value(field.spn,b.subList(pos,pos+field.width))
                pos+=field.width
                v
            }
            out.add(Snapshot(dtc,values,note))
            pos=end
        }
        return out
    }

    // Only whole-byte scalar quantities whose meanings do not depend on other PGN flags.
    // Reuse Mini's scales and service-value ceilings, never synthesize an 8-byte broadcast.
    private val labels=mapOf(
        84 to "Скорость|км/ч", 91 to "Педаль акселератора|%", 92 to "Нагрузка двигателя|%",
        94 to "Подача топлива|бар", 95 to "Перепад на топливном фильтре|бар",
        100 to "Давление масла|бар", 102 to "Наддув|кПа", 105 to "Воздух во впуске|°C",
        108 to "Атмосферное давление|кПа", 110 to "Охлаждающая жидкость|°C",
        114 to "Ток АКБ|А", 115 to "Ток генератора|А", 124 to "Уровень масла КПП|%",
        127 to "Давление масла КПП|бар", 157 to "Давление в рампе|бар",
        158 to "Напряжение ЭБУ|В", 161 to "Первичный вал|об/мин", 167 to "Зарядка|В",
        174 to "Температура топлива|°C", 175 to "Масло двигателя|°C", 176 to "Масло турбины|°C",
        177 to "Масло КПП|°C", 182 to "Топливо за поездку|л", 183 to "Расход топлива|л/ч",
        190 to "Обороты двигателя|об/мин", 191 to "Выходной вал|об/мин",
        244 to "Пробег за поездку|км", 245 to "Пробег|км", 247 to "Наработка|ч",
        250 to "Израсходовано топлива|л", 513 to "Крутящий момент|%",
        521 to "Педаль тормоза|%", 522 to "Пробуксовка сцепления|%", 526 to "Передаточное число|",
        1087 to "Давление в контуре 1|бар", 1088 to "Давление в контуре 2|бар",
        1761 to "Уровень AdBlue|%", 3031 to "Температура AdBlue|°C",
        3251 to "Перепад на DPF|кПа", 3563 to "Абсолютное давление во впуске|кПа",
        3719 to "Сажа DPF|%", 3720 to "Зола DPF|%", 4360 to "Вход SCR|°C", 4363 to "Выход SCR|°C"
    )
    private val signals by lazy {
        MiniJ1939Parameters.signals.filter { it.spn in labels && it.bitShift==0 && !it.noxReady }
            .groupBy { it.spn }.mapValues { it.value.singleOrNull() }
    }

    fun describe(v:Value):String {
        val id="SPN ${v.spn}"
        if(v.spn==899 && v.raw.size==1) {
            val mode=v.raw.single() and 15
            return "$id · режим момента " + (if(mode==15) "нет данных" else "код $mode")
        }
        val s=signals[v.spn]
        if(s==null || s.length!=v.raw.size) return "$id · ${v.raw.size} байт, без пересчёта"
        val (name,unit)=labels.getValue(v.spn).split('|')
        val raw=v.raw.foldRight(0L){ b,acc -> (acc shl 8) or b.toLong() }
        if(raw>s.maxRaw) return "$id · $name · нет значения"
        val value=BigDecimal.valueOf(raw*s.scale+s.bias).setScale(3,RoundingMode.HALF_UP)
            .stripTrailingZeros().toPlainString()
        return "$id · $name $value $unit".trimEnd()
    }
}
