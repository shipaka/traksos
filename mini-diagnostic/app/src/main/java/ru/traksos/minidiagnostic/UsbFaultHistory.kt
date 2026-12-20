package ru.traksos.minidiagnostic

/** Observed MP3 A1/E1 and 18/58 lists with 17/57 details. No outbound commands. */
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

    private val byCommand=AddressedFaultProfile.entries.associateBy { it.request }
    private val addressed=mutableListOf<String>()

    private fun record(source:String,profile:AddressedFaultProfile,frame:Int,reply:String?,suffix:String="") {
        if(count>=256){skipped++;return}
        count++
        val text=when(reply){
            null->"Обмен не подтверждён"
            "*!"->"Отказ адаптера"
            "*255"->"Итоговый ответ не подтверждён"
            else->profile.summary(reply)
        }
        val mode=if(profile.request.startsWith("*609_"))"A1/E1" else "18/58"
        val body=if(text!=null && text.startsWith(profile.label)) text
            else profile.label+"\n"+(text?:"Формат списка не подтверждён")
        addressed.add("$source · $mode · TX $frame\n$body$suffix")
    }

    // Only the seven exchanges of a one-block Mini read. Keep at most one
    // session, and defer decisions until all RX fragments (including extras)
    // and the recorded closing reply have been seen.
    private class Exchange(val command:String,val frame:Int){
        private val rx=CdpJ1939RawReply()
        private var size=0
        fun append(bytes:ByteArray){
            size+=bytes.size
            if(size<=256)rx.feed(bytes)
        }
        fun reply():String?=if(size>256)null else rx.logical()?.let{"*$it"}
    }
    private var source=""
    private var invalid=false
    private val exchanges=mutableListOf<Exchange>()
    fun sppChunk(name:String,tx:Boolean,line:Int,bytes:ByteArray){
        if(name!=source){
            finishSpp()
            source=name
        }
        if(tx){
            if(exchanges.size==7){invalid=true;return}
            exchanges.add(Exchange(String(bytes,Charsets.US_ASCII).removeSuffix("\r"),line))
        }else if(exchanges.isEmpty())invalid=true
        else if(!invalid)exchanges.last().append(bytes)
    }
    fun finishSpp(){
        val q=exchanges
        val list=q.getOrNull(5)
        val profile=list?.let{byCommand[it.command]}
        if(profile!=null && list!=null){
            fun matches(i:Int,cmd:String,reply:String)=q[i].command==cmd && q[i].reply()==reply
            fun status(i:Int,busy:Boolean):Boolean{
                if(q[i].command!="*203")return false
                val raw=q[i].reply()?:return false
                val state=Mp3AdapterStatus.parse(raw+"\r")?:return false
                return state.busy==busy && state.centivolts>0
            }
            val valid=!invalid && matches(0,"*20A","*CDP+") && matches(1,"*201","*3201") &&
                status(2,false) && matches(3,profile.opening,"*2") && status(4,true)
            val closing=q.getOrNull(6)
            val observed=list.reply()
            val accepted=valid && (closing?.command==profile.closing ||
                (closing==null && observed in listOf("*!","*255")))
            val closed=valid && closing!=null && matches(6,profile.closing,"*1")
            record(source,profile,list.frame,if(accepted)observed else null,
                if(closed)"\nЗакрытие подтверждено" else "\nЗакрытие не подтверждено")
        }
        exchanges.clear()
        invalid=false
        source=""
    }

    fun boundary(usb:String) { current.remove(usb) }
    fun relevant(command:String)=command in byCommand || command in lists || prefixes.keys.any { command.startsWith(it) }
    fun pair(usb:String,command:String,reply:String,frame:Int) {
        val selected=byCommand[command]
        if(selected!=null){
            boundary(usb)
            // SPP is assembled separately from raw chunks, not individual lines.
            if(usb.startsWith("SPP №"))return
            if(command !in lists){
                record("USB $usb",selected,frame,reply)
                return
            }
        }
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
        addAll(addressed)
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
