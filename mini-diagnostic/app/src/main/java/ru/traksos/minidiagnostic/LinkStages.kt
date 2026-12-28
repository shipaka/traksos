package ru.traksos.minidiagnostic

internal object LinkStages {
    private val byte=Regex("[0-9A-Fa-f]{2}")
    private fun ascii(line:String):String? {
        if(line.length !in 2..767)return null
        return line.split(' ').map{
            if(!byte.matches(it))return null
            it.toInt(16).toChar()
        }.joinToString("")
    }
    // Each line describes a recorded pair only. A complete fault list is
    // validated separately by MiniSppArchive and UsbFaultHistory.
    private val stages by lazy {
        buildMap<String,String> {
            for(p in AddressedFaultProfile.entries){
                if(p.fieldRequest!=null){
                    put(p.opening,"Открытие MP3 · "+p.name.removePrefix("ECU_"))
                    continue
                }
                val plan=AddressedPrecheck.forProfile(p)
                val addr=plan.opening.split('_')[3]
                val id=if(plan.query.contains("_22_F1_86"))"F186" else "2103"
                put(plan.opening,"Открытие MP3 · $addr")
                put(p.opening,"Открытие MP3 · $addr")
                put(plan.closing,"Закрытие MP3 · $addr")
                put(p.closing,"Закрытие MP3 · $addr")
                put(plan.query,"$id · $addr")
            }
        }
    }
    fun rows(log:String, includeStatus:Boolean=false):List<String>{
        val header=log.lineSequence().firstOrNull()?:return emptyList()
        if(!header.startsWith("START "))return emptyList()
        val mode=header.substringAfterLast(" MODE=")
        if(mode!="mp3snapshot" && mode!="j1939pilot")return emptyList()
        val out=mutableListOf<String>()
        var label=""
        var cmd=""
        var start=0L
        var sent=false
        var reply=""
        var last=0L
        var broken=false
        fun flush(){
            if(label.isEmpty())return
            val result=when{
                !sent->"отправка не подтверждена"
                broken->"неполная или повреждённая запись"
                reply.isEmpty()->"ответ не записан"
                reply=="*!\r" && label.startsWith("Открытие 65B")->
                    "отказ адаптера *! при инициализации J1939 · причина неизвестна"
                reply=="*!\r"->"отказ адаптера *! · причина неизвестна"
                reply=="*255\r*!\r"->"после *255 получен отказ *!"
                reply=="*255\r"->"*255 · итог не подтверждён"
                reply=="*1\r" && cmd==CdpJ1939Envelope.RESET_OR_CLOSE->"адаптер вернул 1"
                cmd=="*203"->Mp3AdapterStatus.parse(reply)?.display() ?: "статус не распознан"
                reply=="*1\r" && label.startsWith("Закрытие")->"завершение подтверждено"
                reply=="*2\r" && label.startsWith("Открытие")->"адаптер подтвердил открытие · ответ ЭБУ проверяется отдельно"
                (label.startsWith("2103") || label.startsWith("F186")) && reply.endsWith("\r") &&
                    AddressedFaultProfile.entries.any { p->
                        if(p.fieldRequest!=null)return@any false
                        val plan=AddressedPrecheck.forProfile(p)
                        plan.query==cmd && plan.accepts(reply.dropLast(1))
                    }->if(label.startsWith("2103"))"эхо 61 03 получено" else "эхо 62 F1 86 получено"
                else->"неподтверждённый ответ"
            }
            val time=if(!broken && sent && reply.endsWith("\r") && last>=start)" · "+(last-start)+" мс" else ""
            out.add(label+" · "+result+time)
            label=""
        }
        for(line in log.lineSequence().drop(1)){
            if(line.startsWith("START ") || line.startsWith("--- SESSION "))return emptyList()
            if(out.size>=40)break
            val f=line.split(' ',limit=3)
            if(f.getOrNull(1)=="END" && f.size<3){broken=true;flush();break}
            if(f.size<3){if(line.isNotBlank())broken=true;continue}
            val ms=f[0].toLongOrNull()
            if(ms==null || ms<0){broken=true;continue}
            when(f[1]){
                "TX_ATTEMPT"->{
                    flush()
                    if(out.size>=40)break
                    start=ms
                    last=ms
                    sent=false
                    broken=false
                    reply=""
                    val tx=ascii(f[2])?:continue
                    if(!tx.endsWith("\r"))continue
                    cmd=tx.dropLast(1)
                    if(mode=="j1939pilot"){
                        if(cmd==CdpJ1939Envelope.RESET_OR_CLOSE)label="Сброс или закрытие 607"
                        else {
                            val route=CdpJ1939Route.entries.firstOrNull{it.initCommand==cmd}?:continue
                            label="Открытие 65B · "+route.label
                        }
                    }else label=if(includeStatus && cmd=="*203")"Статус адаптера" else stages[cmd].orEmpty()
                }
                "EVENT"->if(label.isNotEmpty()){
                    when {
                        f[2]=="TX_OK"->{
                            if(sent || ms<last)broken=true
                            sent=true
                            last=ms
                        }
                        f[2].startsWith("J1939_ROUTE_")->flush()
                        f[2]=="SPP_CONNECTED" || f[2]=="SPP_DISCONNECTED" || f[2]=="TX_FAILED"->{
                            if(!reply.endsWith("\r"))broken=true
                            flush()
                        }
                    }
                }
                "RX"->if(label.isNotEmpty()){
                    val part=ascii(f[2])
                    if(!sent || part==null || ms<last || reply.length+part.length>96)broken=true
                    else {reply+=part;last=ms}
                }
                "END"->{if(ms<last)broken=true;flush();break}
            }
        }
        flush()
        return out
    }
}