package ru.traksos.minidiagnostic

import androidx.compose.material3.*
import androidx.compose.runtime.*

/** Reference only. No transport or execution path from pasted text. */
internal data class MiniOemEntry(val block:String,val address:String,val setup:String,
    val request:String?,val profile:AddressedFaultProfile?=null){
    val description get()=listOfNotNull("$block · 0x$address",setup.takeIf{it.isNotBlank()},
        request ?: "Только проверка связи").joinToString("\n")
    fun matches(input:String):Boolean {
        val q=input.trim().uppercase()
        return q.isEmpty() || address==q.removePrefix("0X") || block.contains(q,true) ||
            setup.contains(q,true) || request?.contains(q,true)==true
    }
    fun codes(reply:String):List<String>?{
        if(request==null || reply.length !in 1..8192)return null
        val p=profile ?:return ScaniaS6.decode(reply)
        if(p.summary(reply)==null)return null
        return p.screenCodes(reply)
    }
}

internal fun miniOemEntries(steps:List<MiniDriverStep>):List<MiniOemEntry> = steps.flatMap{step->
    when(step){
        MiniDriverStep.Scania -> ScaniaS6.addresses().mapIndexed{index,id->
            val info=miniEquipment("S6_"+id)
            val block=if(info==null)"ЭБУ" else info.mark+" · "+info.name
            MiniOemEntry((if(index>=7)"Кандидат · " else "")+block,id,
                "*66A_1_250_18DA"+id+"FA_18DAFA"+id+"_000_0\nОпознавание · *608_1A_80",
                "*608_17_FF_FF")
        }
        is MiniDriverStep.Address -> {
            val p=step.profile
            val id=p.request.orEmpty().substringBefore("_F2").substringAfterLast('_')
            if(p.archiveOnly || !id.matches(Regex("[0-9A-F]{2}")))emptyList()
            else listOf(MiniOemEntry(step.title,id,"",p.request.takeIf{p.canReadList},p))
        }
        else -> emptyList()
    }
}

@Composable
internal fun MiniOemDetails(steps:List<MiniDriverStep>){
    val entries=remember(steps){miniOemEntries(steps)}
    if(entries.isEmpty())return
    var query by remember(steps){mutableStateOf("")}
    var reply by remember(steps,query){mutableStateOf("")}
    val exact=query.trim().uppercase().removePrefix("0X")
    val found=if(exact.matches(Regex("[0-9A-F]{2}")))entries.filter{it.address==exact}
        else entries.filter{it.matches(query)}
    Text("Фирменное чтение · "+entries.size+" адресов. Запрос ошибок выполняется после опознавания. Здесь можно разобрать запись без отправки команд.")
    if(MiniDriverStep.Scania in steps)
        Text("Scania S6 · 250 кбит/с. Кабель AutoPi 5/9 → 6/14 описан для J1939 и не подтверждает разводку S6.",style=MaterialTheme.typography.bodySmall)
    else Text("Справка только для MP2 · X13, контакт 7 K-line, 9 MR, 12 радио. Для MP3 требуется отдельная схема.",style=MaterialTheme.typography.bodySmall)
    OutlinedTextField(query,{query=it.take(128)},singleLine=true,label={Text("Блок, адрес или команда CDP+")})
    if(found.isEmpty())Text("В выбранном плане совпадений нет")
    for(item in found)Text(item.description,style=MaterialTheme.typography.bodySmall)
    val item=found.singleOrNull() ?:return
    if(item.request==null)return
    OutlinedTextField(reply,{reply=it.take(8193)},label={Text("Ответ CDP+ для выбранного адреса")})
    if(reply.isNotBlank()){
        val codes=if(reply.length>8192)null else item.codes(reply.trim())
        Text(when{
            codes==null -> "Ответ не распознан"
            codes.isEmpty() -> "В этой записи кодов нет"
            else -> codes.joinToString("\n")
        })
    }
}
