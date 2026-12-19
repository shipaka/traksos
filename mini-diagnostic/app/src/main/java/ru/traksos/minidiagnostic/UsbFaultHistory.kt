package ru.traksos.minidiagnostic

/** Observed MP3 18/58 lists and 17/57 details only. No outbound commands. */
internal class UsbFaultHistory {
    private val lists=mapOf(
        "*608_84_15_F2_18_02_FF_FF" to "15",
        "*608_80_91_F2_04_18_02_FF_FF" to "91",
        "*608_84_3D_F2_18_02_FF_FF" to "3D",
        "*608_84_BA_F2_18_02_FF_FF" to "BA",
        "*608_80_40_F2_04_18_02_FF_FF" to "40"
    )
    private val prefixes=mapOf(
        "*608_80_91_F2_03_17_" to "91", "*608_83_3D_F2_17_" to "3D",
        "*608_83_BA_F2_17_" to "BA", "*608_08_80_40_F2_03_17_" to "40"
    )
    private data class ListRead(val frame:Int,val codes:Map<String,Int>,val details:MutableMap<String,String> = linkedMapOf())
    private val history=linkedMapOf<String,MutableList<ListRead>>()
    private val current=mutableMapOf<String,ListRead>()
    private var skipped=0
    private var count=0
    private fun hex(n:Int)=n.toString(16).uppercase().padStart(2,'0')
    private fun decimal(response:String):List<Int>? {
        if (!response.startsWith("*") || response.length>800) return null
        return response.drop(1).split(' ').map {
            if (it.length !in 1..3 || it.any { c -> c !in '0'..'9' }) return null
            it.toInt().takeIf { n -> n<=255 } ?: return null
        }
    }

    fun boundary(usb:String) { current.remove(usb) }
    fun relevant(command:String)=command in lists || prefixes.keys.any { command.startsWith(it) }
    fun pair(usb:String,command:String,reply:String,frame:Int) {
        val ecu=lists[command]
        if (ecu!=null) {
            boundary(usb)
            val b=decimal(reply)
            if (b==null || b.size<2 || b[0]!=88 || b[1]>64 || b.size!=2+3*b[1] || count>=256) {
                skipped++
                return
            }
            val codes=linkedMapOf<String,Int>()
            for (i in 2 until b.size step 3) {
                val id=hex(b[i])+hex(b[i+1])
                if (codes.put(id,b[i+2])!=null) { skipped++; return }
            }
            val list=ListRead(frame,codes)
            count++
            history.getOrPut("$usb · ЭБУ $ecu") { mutableListOf() }.add(list)
            current[usb]=list
            return
        }
        val prefix=prefixes.keys.firstOrNull { command.startsWith(it) } ?: return
        val address=prefixes.getValue(prefix)
        val list=current[usb]
        val id=command.removePrefix(prefix)
        val code=id.replace("_","")
        if (list==null || history["$usb · ЭБУ $address"]?.lastOrNull() !== list ||
            !Regex("[0-9A-F]{2}_[0-9A-F]{2}").matches(id) || code !in list.codes ||
            code in list.details || frame<=list.frame) { skipped++; return }
        val b=decimal(reply)
        list.details[code]=when {
            address=="40" && code=="030D" && reply=="*255" -> "получено *255 · подробности не подтверждены"
            reply=="*!" -> "отказ *! на подробности"
            address=="40" || b==null || b.size!=11 || b[0]!=87 || b[1]!=1 ||
                hex(b[2])+hex(b[3])!=code -> "подробности без подтверждённого эха"
            b[4]!=list.codes[code] -> "различаются байты состояния списка и подробностей"
            else -> "эхо и состояние совпали" + (Mp3RecordedFaultSeries.possibleTime(b.takeLast(4))
                ?.let { " · возможная отметка $it без года и часового пояса" } ?: "")
        }
    }
    fun rows():List<String> = buildList {
        for ((key,reads) in history) {
            for ((i,s) in reads.withIndex()) add(buildString {
                append("USB $key · список "+(i+1)+" · TX "+s.frame)
                if (s.codes.isEmpty()) append("\nПоложительный ответ · 0 кодов")
                for ((code,status) in s.codes) {
                    append("\n$code · состояние "+hex(status)+" · "+(s.details[code] ?: "нет пары подробностей"))
                }
                if (i>0) {
                    val prev=reads[i-1].codes
                    fun diff(title:String,ids:Collection<String>) {
                        if (ids.isNotEmpty()) append("\n$title · "+ids.joinToString())
                    }
                    diff("Повторились",prev.keys.intersect(s.codes.keys))
                    diff("Только в предыдущем",prev.keys-s.codes.keys)
                    diff("Только в этом",s.codes.keys-prev.keys)
                    diff("Изменилось состояние",s.codes.keys.filter { it in prev && prev[it]!=s.codes[it] })
                }
            })
        }
        if (skipped>0) add("Не включено пар без однозначной привязки или сверх лимита · $skipped")
    }
}
