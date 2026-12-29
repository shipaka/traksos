package ru.traksos.minidiagnostic

import androidx.compose.material3.*
import androidx.compose.runtime.*

/** Offline comparison only. Do not construct an adapter command from a CAN address. */
internal object MiniUdsProfileCheck {
    private val rx=Regex("18DAF2[0-9A-F]{2}")
    fun accepts(v:MiniProfileIndex.Variant)=!v.excluded && v.sim=="1" &&
        v.make in setOf("Volvo","Renault Trucks") && v.pattern=="68_1_500_*" &&
        rx.matches(v.key) && v.connection.responseId==v.key && v.connection.requestId!=null

    fun candidates(raw:String):List<MiniProfileIndex.Variant>{
        if(raw.length !in 30..256)return emptyList()
        val p=raw.trim().uppercase().split('_')
        if(p.size<7 || p[0]!="*668" || p[1]!="1" || p[2]!="500" || !rx.matches(p[4]))return emptyList()
        return MiniProfileIndex.rows.filter{accepts(it) && it.key==p[4] && it.connection.requestId==p[3]}
    }

    // One reassembled UDS payload, no CAN ID, PCI, padding or CDP framing.
    fun decode(raw:String):List<String>?{
        if(raw.length !in 8..12284)return null
        val words=raw.trim().uppercase().split(Regex("\\s+"))
        if(words.size !in 3..4095 || words.take(2)!=listOf("59","02") || (words.size-3)%4!=0)return null
        val hex=Regex("[0-9A-F]{2}")
        if(words.any{!hex.matches(it)})return null
        val mask=words[2].toInt(16)
        if(mask==0)return null
        val seen=mutableSetOf<String>()
        val states=listOf("тест не пройден","сбой в этом цикле","ожидает подтверждения","подтверждена",
            "тест не завершён после сброса","сбой после сброса","тест не завершён в этом цикле","запрошена индикация")
        return words.drop(3).chunked(4).map{record->
            val dtc=record.take(3).joinToString("")
            val flags=record.last().toInt(16)
            if(!seen.add(dtc) || flags==0 || (flags and mask)!=flags)return null
            val labels=states.filterIndexed{i,_->(flags and (1 shl i))!=0}
            dtc+" · 0x"+record.last()+" · "+labels.joinToString(", ")
        }
    }
}

@Composable
internal fun MiniUdsRecord(v:MiniProfileIndex.Variant){
    if(!MiniUdsProfileCheck.accepts(v))return
    var raw by remember(v.number){mutableStateOf("")}
    Text("Если в журнале есть запрос UDS 19 02 FF, вставьте собранный ответ для "+v.key+
        " без заголовков. Поддержка запроса этим блоком не подтверждена.",style=MaterialTheme.typography.bodySmall)
    OutlinedTextField(raw,{raw=it.take(12285)},label={Text("Ответ HEX · 59 02 …")})
    if(raw.isNotBlank()){
        val rows=remember(raw){MiniUdsProfileCheck.decode(raw)}
        Text(when{
            rows==null->"Проверьте длину ответа, маску и статусы"
            rows.isEmpty()->"В этом ответе нет записей по маске"
            else->rows.joinToString("\n")
        })
    }
}
