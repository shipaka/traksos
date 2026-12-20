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
    fun rows(log:String):List<String>{
        val mode=log.lineSequence().firstOrNull()?.substringAfterLast(" MODE=")
        if(mode!="mp3snapshot" && mode!="j1939pilot")return emptyList()
        val out=mutableListOf<String>()
        var label=""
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
                reply=="*!\r"->"отказ адаптера *! · причина неизвестна"
                reply=="*255\r*!\r"->"после *255 получен отказ *!"
                reply=="*255\r"->"*255 · итог не подтверждён"
                reply=="*1\r" && label.startsWith("Закрытие")->"завершение подтверждено"
                reply=="*2\r" && label.startsWith("Открытие")->"адаптер подтвердил открытие · ответ ЭБУ проверяется отдельно"
                label.startsWith("2103") && reply.matches(Regex("""\*97 3( [0-9]{1,3}){5}\r""")) &&
                    reply.drop(1).trim().split(" ").all{it.toInt() in 0..255}->"эхо 61 03 получено"
                else->"неподтверждённый ответ"
            }
            val time=if(!broken && sent && reply.endsWith("\r") && last>=start)" · "+(last-start)+" мс" else ""
            out.add(label+" · "+result+time)
            label=""
        }
        for(line in log.lineSequence()){
            if(out.size>=40)break
            val f=line.split(' ',limit=3)
            if(f.size<3)continue
            val ms=f[0].toLongOrNull()?:continue
            when(f[1]){
                "TX_ATTEMPT"->{
                    flush()
                    if(out.size>=40)break
                    start=ms
                    last=ms
                    sent=false
                    broken=ms<0
                    reply=""
                    val tx=ascii(f[2])?:continue
                    if(!tx.endsWith("\r"))continue
                    val cmd=tx.dropLast(1)
                    if(mode=="j1939pilot"){
                        val route=CdpJ1939Route.entries.firstOrNull{it.initCommand==cmd}?:continue
                        label="Открытие 65B · "+route.label
                    }else{
                        val block=Mp3Snapshot.values().firstOrNull{it.init==cmd || it.identificationInit==cmd}
                        val closed=Mp3Snapshot.values().firstOrNull{it.close==cmd || it.identificationClose==cmd}
                        if(closed!=null)label="Закрытие MP3 · "+closed.addr
                        else if(block!=null)label="Открытие MP3 · "+block.addr
                        else for(m in Mp3Snapshot.values())if(cmd=="*608_87_"+m.addr+"_F2_21_03_FF_FF_FF_FF_FF")
                            label="2103 · "+m.addr
                    }
                }
                "EVENT"->if(f[2]=="TX_OK")sent=true else if(f[2].startsWith("J1939_ROUTE_"))flush()
                "RX"->if(label.isNotEmpty()){
                    val part=ascii(f[2])
                    if(!sent || part==null || ms<last || reply.length+part.length>96)broken=true
                    else {reply+=part;last=ms}
                }
                "END"->{flush();break}
            }
        }
        flush()
        return out
    }
}