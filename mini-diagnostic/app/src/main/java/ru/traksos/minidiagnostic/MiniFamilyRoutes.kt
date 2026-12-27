package ru.traksos.minidiagnostic

/** Receive-only. Keep raw traffic scoped to one device and one adjacent TX/RX.
 * Catalog agreement gives a list of candidates, never permission to transmit. */
internal class MiniFamilyRoutes {
    private data class Tx(val cmd:String, val frame:Int, val time:Long)
    // Import only. Keep the matching frame numbers, never the identity payload.
    private class Chain(val label:String,val opening:Int,val address:String?=null,val format:String?=null,
        val observeCloseOnly:Boolean=false){
        val rows=mutableListOf<Int>()
        var identity:Int?=null
        fun closes(cmd:String):Boolean {
            if(address==null)return cmd=="*607"
            val m=kwpClose.matchEntire(cmd) ?: return false
            val (fmt,target,body)=m.destructured
            return fmt==format && target==address &&
                ((fmt=="81" && body=="82") || (fmt=="80" && body=="01_82"))
        }
    }
    private class State {
        val iso=Trailer66B()
        var chain:Chain?=null
        var requestedMid:Int?=null
        var legacyOpening:Int?=null
        // Only exact, recorded no-selector MID136/163/232 demo prefix.
        // Negative means direct adjacent PID194 only; never authorizes TX.
        var legacyPrefix=-1
        var lastFrame:Int?=null
        var lastTime:Long?=null
        var pending:Tx?=null
        var route=""
        var recordedFamily=""
        var scaniaAddress=""
        var probePriority=""
        var identified=false
        var trailer=false
        val records=mutableListOf<String>()
    }
    private val devices=mutableMapOf<String,State>()
    private val observed=linkedSetOf<String>()
    private val lists=mutableListOf<String>()
    fun routes()=observed.toList()
    private val endings=mutableMapOf<Int,String>()
    fun faults()=lists.mapIndexed{i,text->text+endings[i].orEmpty()}
    fun boundary(device:String){devices.remove(device)}
    fun feed(device:String,tx:Boolean,line:String,frame:Int,us:Long){
        if(line.isEmpty() || line.length>4096 || !line.startsWith("*")){
            boundary(device)
            return
        }
        val prior=devices[device]
        if(tx && prior!=null && (prior.chain!=null || prior.requestedMid!=null) && (frame<=(prior.lastFrame ?: -1) ||
            us-(prior.lastTime ?: us) !in 0L..10_000_000L))boundary(device)
        val state=devices.getOrPut(device){State()}
        val exactTrailerTimeoutClose=tx && state.pending?.cmd=="*606T" && state.iso.acceptsTimeoutClose(line)
        state.iso.feed(tx,line,frame,us)?.let { if(observed.size<128)observed.add("USB $device · $it") }
        if(tx){
            if(state.pending!=null){
                if(state.pending?.cmd=="*606T" && (line=="*607" || exactTrailerTimeoutClose)){
                    state.chain=null
                    state.pending=Tx(line,frame,us)
                    return
                }
                boundary(device)
                return
            }
            state.pending=Tx(line,frame,us)
            return
        }
        val q=state.pending
        if(q==null || frame<=q.frame || us-q.time !in 0L..(if(q.cmd=="*606T")36_000_000L else 10_000_000L)){
            boundary(device)
            return
        }
        state.pending=null
        state.lastFrame=frame
        state.lastTime=us
        val cmd=q.cmd
        val prefix="USB $device · TX ${q.frame} · "
        fun route(label:String){if(observed.size<128)observed.add("USB $device · $label")}
        fun list(text:String){if(lists.size<256)lists.add(prefix+text)}
        fun evidence(chain:Chain,text:String){
            if(lists.size>=256)return
            val i=lists.size
            chain.rows.add(i)
            val echo=chain.identity?.let{" · эхо TX $it"}.orEmpty()
            list("$text · открытие TX ${chain.opening}$echo · RX $frame")
            endings[i]=" · закрытие не подтверждено"
        }
        if(cmd.startsWith("*607") || cmd=="*20A"){
            val chain=state.chain
            if(chain!=null && chain.closes(cmd)){
                if(line=="*1"){
                    for(i in chain.rows)endings[i]=" · закрытие TX ${q.frame} / RX $frame"
                    if(chain.observeCloseOnly)route("${chain.label} · закрытие TX ${q.frame} / RX $frame принято адаптером; список ЭБУ не получен")
                }else if(chain.observeCloseOnly)route("${chain.label} · закрытие не подтверждено; список ЭБУ не получен")
            }
            boundary(device)
            return
        }
        if(cmd.startsWith("*66") || cmd.startsWith("*64") || cmd.startsWith("*65") || cmd.startsWith("*63")){
            state.chain=null
            state.requestedMid=null
            state.legacyOpening=null
            state.legacyPrefix=-1
            state.route=""
            state.recordedFamily=""
            state.scaniaAddress=""
            state.probePriority=""
            state.identified=false
            state.trailer=false
            state.records.clear()
            val legacy=j1708.matchEntire(cmd)
            if(legacy!=null){
                // CDP+ 83d021ca… dispatcher 003a6 → 10516 → 10bc8 → 1e84a.
                // *1 precedes parsing the parameter at 1e990. Never infer a MID or DTC.
                val (mode,value,pair)=legacy.destructured
                val mid=value.toIntOrNull(16)
                if(line=="*1" && mode=="_" && mid!=null && mid in 128..254 && mid!=172){
                    state.requestedMid=mid
                    state.legacyOpening=q.frame
                    if(pair.isEmpty() && mid in setOf(136,163,232))state.legacyPrefix=0
                }
                val port=if(pair.isEmpty())"проверка кабеля" else "селектор $pair"
                val result=when(line){
                    "*1" -> "ответ адаптера, связь с ЭБУ не установлена по этой записи"
                    "*Wrong cable!" -> "адаптер отклонил кабель"
                    else -> "открытие не подтверждено"
                }
                route("J1708 · 9600 бит/с · $port · поле ${value.ifEmpty{"—"}}"+
                    (if(mode=="N")" · режим N" else "")+" · $result"+MiniDemoReference.legacy(cmd,line))
                return
            }
            // The observed 500 kbit/s probes contain an extra broadcast trailer.
            // CDP+ accepted the configuration even when identification later failed.
            val probe=observed500.matchEntire(cmd)
            if(probe!=null){
                val id=probe.groupValues[1]
                if(id!=probe.groupValues[2])return
                val label="Scania · "+id+"DAFA00 · 500 кбит/с"
                if(line=="*256"){
                    state.route="PROBE "+label
                    state.probePriority=id
                    route(label+" · настройка принята адаптером")
                }else route(label+" · настройка не подтверждена")
                return
            }
            val scania=scaniaOpening.matchEntire(cmd)
            if(scania!=null && line=="*256"){
                val (speed,priority,address,replyPriority,replyAddress)=scania.destructured
                if(priority!=replyPriority || address!=replyAddress)return
                if(speed=="500"){
                    if(priority+address in scania500)
                        route("Кандидат Scania · "+priority+"DAFA"+address+" · 500 кбит/с · список не проверен")
                    return
                }
                if(priority!="18" || !ScaniaS6.acceptsAddress(address))return
                state.route="Scania · адрес $address"
                state.scaniaAddress=address
                route("Профиль Scania · адрес $address · 250 кбит/с"+
                    MiniDemoReference.scania(address,MiniAutocomMatrix.scania[address] ?: 0))
                return
            }
            if(cmd=="*66C_6E_125_0_4F0_4F1" && line=="*2"){
                state.trailer=true
                return
            }
            val key=man[cmd]
            if(key!=null){
                val parts=cmd.split('_')
                if(line=="*2" && parts[2] in setOf("80","81"))
                    state.chain=Chain("MAN · $key · поле ${parts[3]}",q.frame,parts[3],parts[2])
                route("MAN · $key · "+when(line){
                    "*2" -> "открытие принято адаптером"
                    "*Wrong target" -> "адаптер отклонил адрес блока"
                    "*No respons" -> "блок не ответил при открытии"
                    else -> "открытие не подтверждено"
                })
                return
            }
            // The 25 Dec isolated Bluetooth capture has the long F191
            // form, not the shorter 668 form in the research catalogue.
            // Match only the two exact existing bench constants; do not
            // infer model identity or physical pin mapping from a command.
            val fh4=when(cmd){
                CdpBtBenchProfile.VOLVO_FH4_ENGINE.opening -> "18DAF210"
                CdpBtBenchProfile.VOLVO_FH4_EBS.opening -> "18DAF228"
                else -> null
            }
            if(fh4!=null){
                val label="Совпадение команды стендового профиля Volvo FH4 · $fh4 · 500 кбит/с"
                route(label+" · не идентификация машины")
                if(echoMatches("22_F1_91",line)){
                    state.chain=Chain(label,q.frame).also{it.identity=q.frame}
                    route("$label · подтверждено эхо F191 в записи; физическая применимость не установлена")
                }else {
                    route("$label · "+CdpReadObservation.exact(line).label)
                    if(line=="*255")state.chain=Chain(label,q.frame,observeCloseOnly=true)
                }
                return
            }
            val pair=sharedOpening.matchEntire(cmd) ?: return
            val address=pair.groupValues[1]
            if(address!=pair.groupValues[2])return
            // TPM occurs under both brand codes but both records name Volvo.
            // Neither a section number nor a matching reply ID proves the make.
            val family=when(address){
                "25" -> "Профиль Volvo · TPM"
                "82" -> "Профиль Volvo · SEM"
                else -> "Volvo / Renault Trucks · "+(shared[address] ?: return)
            }
            val label="$family · 18DAF2$address"
            route("Совпадение профиля · $label")
            // A 668 frame may carry the first data request. Its response is not a 66A ACK.
            val service=pair.groupValues[3]
            val chain=Chain(label,q.frame)
            if(service=="19_02_FF"){
                report(label,line)?.let{state.chain=chain;evidence(chain,it)}
            }else if(echoMatches(service,line)){
                chain.identity=q.frame
                state.chain=chain
                route("$label · подтверждено эхо идентификатора")
            }
            return
        }
        // One adjacent PID request, or the exact four observed demo
        // intermediate exchanges for MID136/163/232 on the same connection.
        // F3 payload shape is not a trusted identity; no source MID survives
        // the adapter conversion (1e356). Never generate any of these TX.
        val mid=state.requestedMid
        if(mid!=null){
            val prefix=state.legacyPrefix
            if(prefix==0 && cmd=="*605T215" && line=="*215"){
                state.legacyPrefix=1;return
            }
            if(prefix==1 && cmd=="*605R03" && line=="*3"){
                state.legacyPrefix=2;return
            }
            if(prefix==2 && cmd=="*608_00_F3"){
                val bytes=ScaniaS6.payload(line,"*243 ")
                if(bytes!=null && bytes.size==32 && (bytes[0].toInt() and 255)==31){
                    state.legacyPrefix=3;return
                }
            }
            if(prefix==3 && cmd=="*203" && line=="*1"){
                state.legacyPrefix=4;return
            }
            val opening=state.legacyOpening
            state.requestedMid=null
            state.legacyOpening=null
            state.legacyPrefix=-1
            if(cmd!="*608_00_C2" || prefix in 1..3 || opening==null){boundary(device);return}
            val label="J1587 · запрос MID $mid · PID 194"
            val context=if(prefix==4)" · совпал префикс тестовой записи, не подтверждение физической связи" else ""
            if(line=="*255"){
                route("$label$context · нет данных, не ноль ошибок")
                state.chain=Chain(label+context,opening,observeCloseOnly=true)
                return
            }
            val codes=TruckJ1587.cdpRecords(line)
            if(codes==null){route("$label$context · ответ не разобран");boundary(device);return}
            val result=codes.joinToString { code ->
                val id=if(code.fmi==null)"расширенный код" else code.kind.name
                "$id ${code.identifier}"+(code.fmi?.let{" FMI $it"}.orEmpty())+
                    (if(code.active)" · активная" else " · сохранённая")+
                    (code.occurrence?.let{" · повторений $it"}.orEmpty())
            }
            // Close evidence only from the same adjacent session. Never
            // treat an imported empty table as a vehicle-wide clean result.
            val chain=Chain(label,opening)
            state.chain=chain
            evidence(chain,"$label$context · источник не указан · "+result.ifEmpty{"пустая таблица"})
            return
        }
        val chain=state.chain
        if(chain!=null){
            // Allow the recorded adapter status poll. A new service, malformed
            // reply or other target breaks the evidence chain.
            if(cmd=="*203" && busyStatus.matches(line))return
            if(chain.address!=null){
                val id=kwpIdentity.matchEntire(cmd)
                if(id!=null && id.groupValues[2]==chain.address &&
                    ((chain.format=="81" && id.groupValues[1]=="82" && id.groupValues[3].isEmpty()) ||
                     (chain.format=="80" && id.groupValues[1]=="80" && id.groupValues[3]=="02_"))){
                    val data=ScaniaS6.payload(line,"*90 128 ")
                    if(data!=null && data.any{it.toInt() !in setOf(0,-1,32)}){
                        chain.identity=q.frame
                        route("${chain.label} · получен ответ 5A 80, модель не проверена")
                        return
                    }
                }
                val read=kwpRead.matchEntire(cmd)
                if(read!=null){
                    val (fmt,target,len)=read.destructured
                    if(target==chain.address && ((chain.format=="81" && fmt=="84" && len.isEmpty()) ||
                        (chain.format=="80" && fmt=="80" && len=="04_"))){
                        val negative=ScaniaS6.payload(line,"*127 24 ")
                        if(negative!=null && negative.size==1){
                            route("${chain.label} · запрос 18 · отрицательный ответ %02X".format(negative[0]))
                            boundary(device)
                            return
                        }
                        val bytes=ScaniaS6.payload(line,"*88 ")
                        if(bytes!=null && bytes.isNotEmpty() && bytes.size==1+3*(bytes[0].toInt() and 255)){
                            val count=bytes[0].toInt() and 255
                            val records=(0 until count).joinToString{n->
                                val k=1+3*n
                                "%02X%02X/%02X".format(bytes[k],bytes[k+1],bytes[k+2])
                            }
                            evidence(chain,"${chain.label} · совпадение формата 18 · записей $count"+
                                if(records.isEmpty())"" else " · код/статус $records")
                            return
                        }
                    }
                }
            }else if(chain.identity!=null){
                if(cmd=="*608_19_02_FF"){
                    if(line=="*255" && chain.label.startsWith("Совпадение команды стендового профиля Volvo FH4")){
                        route("${chain.label} · нет данных, не ноль ошибок")
                        boundary(device);return
                    }
                    report(chain.label,line)?.let{evidence(chain,it);return}
                }else if(cmd.startsWith("*608_") && echoMatches(cmd.removePrefix("*608_"),line)){
                    chain.identity=q.frame
                    return
                }
            }
            boundary(device)
            return
        }
        if(state.route.startsWith("PROBE ")){
            if(cmd=="*608_1A_80"){
                val label=state.route.removePrefix("PROBE ")
                route(label+when {
                    line=="*! 0x02" -> " · отказ идентификации 0x02"+MiniRecordedGroups.probe(state.probePriority,line)
                    ScaniaS6.hasIdentity(line) -> " · есть ответ идентификации, формат ошибок не проверен"
                    else -> " · идентификация не подтверждена"
                })
            }
            return
        }
        if(state.trailer){
            if(cmd=="*608_10_01"){
                state.identified=line=="*80 1 255 255 255 255 255"
                state.records.clear()
            }
            if(state.identified && cmd.startsWith("*606_1_A1_")){
                if(cmd=="*606_1_A1_01")state.records.clear()
                if(state.records.size>=6 || cmd!="*606_1_A1_0"+(state.records.size+1)){
                    state.identified=false
                    return
                }
                state.records.add(line)
                val values=mutableListOf<Int>()
                val replies=state.records.iterator()
                val result=KnorrRead.list({if(replies.hasNext())replies.next() else "*!"},values)
                if(result!="REFUSED" || line.startsWith("*!") || line.startsWith("*127 "))state.identified=false
                if(result=="COMPLETE" || result=="PARTIAL"){
                    list("Формат Knorr TEBS · значения записей "+values.joinToString()+
                        if(result=="PARTIAL")" · конец списка не подтверждён" else "")
                }else if(result=="EMPTY_MARKER")list("Формат Knorr TEBS · маркер конца без записей")
                else if(result=="ACCESS_DENIED")list("Формат Knorr TEBS · отказ в доступе")
            }
            return
        }
        if(state.route.startsWith("Scania")){
            if(cmd=="*608_1A_80"){
                state.identified=ScaniaS6.hasIdentity(line)
                state.recordedFamily=MiniRecordedGroups.identity(state.scaniaAddress,line)
            }
            if(cmd=="*608_17_FF_FF" && state.identified){
                val codes=ScaniaS6.decode(line)
                val hint=if(codes!=null && state.recordedFamily.isNotEmpty())
                    " · по записи и каталогу: "+state.recordedFamily+" · RX $frame" else ""
                list(state.route+hint+" · "+when{
                    codes==null -> "список не подтверждён"
                    codes.isEmpty() -> "в ответе пустой список"
                    else -> codes.joinToString()
                })
            }
        }
    }

    private fun echoMatches(service:String,reply:String):Boolean {
        if(!service.matches(did))return false
        val bytes=service.split('_')
        val echo="*98 "+bytes[1].toInt(16)+" "+bytes[2].toInt(16)+" "
        val data=ScaniaS6.payload(reply,echo) ?: return false
        return data.any{it.toInt()!=0 && it.toInt()!=-1 && it.toInt()!=32}
    }

    private fun report(label:String,rx:String):String? {
        val bytes=ScaniaS6.payload(rx,"*") ?: return null
        return when(val pdu=UdsDtcDecoder.decode(bytes)){
            is UdsDtcResponse.Report -> when {
                pdu.availabilityMask==0 -> null
                pdu.records.isEmpty() -> "$label · в ответе нет записей по маске"
                else -> "$label · коды UDS "+pdu.records.joinToString{it.code}
            }
            is UdsDtcResponse.Negative -> "$label · отрицательный ответ "+pdu.reason.toString(16).uppercase()
            else -> null
        }
    }

    companion object {
        private val j1708=Regex("""\*66F(?:([_N])([0-9A-F]{2})(?:_([0-9A-F]{2}))?)?""")
        private val kwpIdentity=Regex("""\*608_(80|82)_([0-9A-F]{2})_F0_(02_)?1A_80""")
        private val busyStatus=Regex("""\*1 [0-9]{1,5}""")
        private val kwpRead=Regex("""\*608_(80|84)_([0-9A-F]{2})_F0_(04_)?18_02_FF_FF""")
        private val kwpClose=Regex("""\*607_(80|81)_([0-9A-F]{2})_F0_(01_82|82)""")
        private val observed500=Regex("""\*66A_1_500_(18|1C)DA00FA_(18|1C)DAFA00_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400#?""")
        private val scaniaOpening=Regex("""\*66A_1_(250|500)_(18|1C)DA([0-9A-F]{2})FA_(18|1C)DAFA([0-9A-F]{2})_000_0#?""")
        // SIM 1 only. Match both full IDs. Never pass a 500 kbit/s candidate to the S6 decoder.
        private val scania500=setOf("1800","1801","1817","181D","182A","1830","1845","184A",
            "1853","18DD","18DE","18E8","18EC","18ED","18EE","1C03","1C0B","1C19","1C1E",
            "1C27","1C38","1C3D","1C47","1C4C","1C50","1C7E","1CE6")
        private val sharedOpening=Regex("""\*668_1_500_18DA([0-9A-F]{2})F2_18DAF2([0-9A-F]{2})_000_0_([0-9A-F]{2}(?:_[0-9A-F]{2}){0,31})#?""")
        private val did=Regex("22_[0-9A-F]{2}_[0-9A-F]{2}")
        // Three addresses repeat under a different SIM. Do not select one by name alone.
        private val shared=mapOf("10" to "Двигатель","11" to "ACM","18" to "TECU",
            "20" to "CCIOM","21" to "FCIOM","22" to "RCIOM","23" to "APM","24" to "VMCU",
            "26" to "WRG","28" to "EBS","30" to "FAS","40" to "CIOM","41" to "TGW",
            "50" to "DACU","51" to "LPOS","52" to "FLS","53" to "SRS","60" to "HMIIOM",
            "61" to "IC","62" to "SID","63" to "VS","80" to "Аудио","98" to "CCM",
            "A0" to "DDM","A1" to "PDM","A2" to "LECM","C0" to "Сигнализация","E6" to "BBM","EE" to "Тахограф")
        private val man=mapOf("*64B_03_81_10_F0_3E" to "EDC7","*64B_03_80_20_F0_01_3E" to "FFR",
            "*64B_03_81_21_F0_3E" to "ZBR2","*64B_03_81_38_F0_3E" to "ECAS2",
            "*64B_03_83_61_F0_30_3E_01" to "Приборы","*64B_03_80_98_F0_01_3E" to "Климат",
            "*64B_03_81_9A_F0_3E" to "D5W","*64B_03_81_9C_F0_3E" to "Airtronic",
            "*64B_03_81_A8_F0_3E" to "Двери",
            "*64B_03_81_FB_F0_3E" to "OBDU","*64B_03_80_31_F0_01_3E" to "RAS EC",
            "*64B_03_81_14_F0_3E" to "EDC7 C32","*64B_03_80_1B_F0_01_3E" to "HydroDrive",
            "*64B_03_81_2D_F0_3E" to "Intarder","*64B_03_81_D0_F0_3E" to "KSM",
            "*64B_03_80_2C_F0_01_3E" to "Pritarder",
            "*64B_03_81_2A_F0_3E" to "кандидат EBS5 SIM 2 · ID 2AA и поле 2A различаются")
    }
}
