package ru.traksos.minidiagnostic

/** Observed MP3 A1/E1 and 18/58 lists with 17/57 details. No outbound commands. */
internal class UsbFaultHistory {
    val intervals=RecordedClearIntervals()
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
    private data class ListRead(val frame:Int,val codes:Map<String,Int>,val confirmed:MutableMap<String,Int> = linkedMapOf(),val details:MutableMap<String,String> = linkedMapOf())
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

    private fun record(source:String,profile:AddressedFaultProfile,frame:Int,reply:String?,suffix:String="",complete:Boolean=true) {
        if(count>=256){skipped++;return}
        count++
        val text=when(reply){
            null->"Обмен не подтверждён"
            "*!"->"Отказ адаптера"
            "*255"->"Итоговый ответ не подтверждён"
            else->profile.summary(reply,complete)
        }
        val mode=if(profile.request.startsWith("*609_"))"A1/E1" else "18/58"
        val body=if(text!=null && text.startsWith(profile.label)) text
            else profile.label+"\n"+(text?:"Формат списка не подтверждён")
        addressed.add("$source · $mode · TX $frame\n$body$suffix")
    }

    // Only the confirmed TX records of a selected one-block read. The mode and
    // profile come from the same complete, deduplicated local session.
    private class Exchange(val command:String,val frame:Int,val startUs:Long){
        private val rx=CdpJ1939RawReply()
        private val maxBytes=if(AddressedFaultProfile.entries.any{it.request==command})
            CdpActrosMp3RecordedReply.LIST_BYTES else 256
        private var size=0
        private var lastUs=startUs
        fun append(bytes:ByteArray,us:Long){
            size+=bytes.size
            lastUs=us
            if(size<=maxBytes)rx.feed(bytes)
        }
        // Use the last fragment and the attempt time, not TX_OK. A complete
        // response at the driver's deadline is already outside the exchange.
        fun late():Boolean {
            val limitMs=when {
                command=="*20A" || command=="*201" -> AutocomMetadataDriver.TIMEOUT_MS
                command=="*203" -> 2200L
                command.startsWith("*644_") || command.startsWith("*64B_") -> 5000L
                else -> 3500L
            }
            return size>0 && lastUs-startUs>=limitMs*1000L
        }
        fun reply():String?=if(size>maxBytes || late())null else rx.logical()?.let{"*$it"}
        fun idleAfter(previous:Exchange):Boolean {
            if(command!="*203" || startUs-previous.lastUs<1_000_000L)return false
            val state=Mp3AdapterStatus.parse((reply() ?: return false)+"\r") ?: return false
            return !state.busy && state.centivolts>0
        }
        fun timing()=if(size==0)"" else " · до последнего RX "+((lastUs-startUs)/1000)+" мс"
        fun reason()=when {
            size==0 -> "Ответ не записан"
            late() -> "Истекло время ожидания ответа"
            reply()==null -> "Неполный или повреждённый ответ"
            reply()=="*!" -> "Отказ адаптера *! · причина неизвестна"
            reply()=="*255" -> "Итоговый ответ не подтверждён"
            else -> "Неожиданный ответ"
        }
    }
    private var source=""
    private var selected:MiniSppArchive.AddressedSession?=null
    private var invalid=false
    private val exchanges=mutableListOf<Exchange>()

    fun beginAddressed(name:String,session:MiniSppArchive.AddressedSession){
        finishSpp()
        source=name
        selected=session
    }
    fun sppChunk(name:String,tx:Boolean,line:Int,bytes:ByteArray,us:Long){
        if(name!=source){
            finishSpp()
            return
        }
        if(tx){
            val profile=selected?.profile
            val limit=(if(profile==AddressedFaultProfile.GM || profile?.fieldRequest!=null)17 else 15) +
                (if(selected?.reused==true)1 else 0)
            if(exchanges.size >= limit){invalid=true;return}
            exchanges.add(Exchange(String(bytes,Charsets.US_ASCII).removeSuffix("\r"),line,us))
        }else if(exchanges.isEmpty())invalid=true
        else if(!invalid)exchanges.last().append(bytes,us)
    }
    fun finishSpp()=finishLocalSpp(null)

    // Only the single-session local viewer requests a structured result.
    // The archive importer and USB review keep their existing text output.
    fun finishLocalSpp(onBlock:((MiniScanBlock)->Unit)?){
        selected?.let { summarize(it,onBlock) }
        exchanges.clear()
        selected=null
        invalid=false
        source=""
    }

    private fun summarize(session:MiniSppArchive.AddressedSession,onBlock:((MiniScanBlock)->Unit)?){
        val profile=session.profile
        val q=exchanges.toMutableList()
        if(q.isEmpty())return
        val checked=session.precheck
        if(profile.archiveOnly || (profile.fieldRequest!=null && !checked))return
        var ecuIdentity:String?=null
        val plan=if(checked)AddressedPrecheck.forProfile(profile) else null
        val prefix=if(plan!=null)plan.commands else emptyList()
        val commands=listOf("*20A","*201","*203")+prefix+listOf(profile.opening,"*203",profile.request,profile.closing)
        val stages=listOf("Модель адаптера","Версия прошивки","Статус до открытия")+
            (if(plan!=null)plan.labels else emptyList())+
            listOf("Открытие блока","Статус после открытия","Список ошибок","Закрытие")
        val listIndex=commands.lastIndex-1
        val checkEnd=2+prefix.size
        fun times():String {
            if(plan==null || q.size<5)return ""
            return "\nПредварительное открытие"+q[3].timing()+
                (0 until plan.copies).joinToString(""){n->
                    val query=q.getOrNull(4+n)
                    if(query?.command==plan.query)"\nОпрос блока "+(n+1)+query.timing() else ""
                }
        }
        fun stop(i:Int,why:String){
            if(count>=256){skipped++;return}
            count++
            val step=q[i]
            addressed.add("$source · TX "+step.frame+"\n"+profile.label+"\n"+stages[i]+" · "+why+
                step.timing()+(if(plan!=null && i in 4 until (4+plan.copies) && step.command==plan.query &&
                    step.reply()=="*!" && q.size==i+2 && q.last().command==plan.closing &&
                    q.last().reply()=="*1")"\nЗакрытие подтверждено" else "")+
                (if(session.checkOnly)"\nПроверка связи не завершена" else "\nСписок ошибок не подтверждён"))
        }
        fun idlePair(i:Int):Boolean {
            if(q.size!=i+2 || session.completed || session.checkOnly)return false
            val first=q[i]
            if(first.command!="*203")return false
            val state=Mp3AdapterStatus.parse((first.reply() ?: return false)+"\r") ?: return false
            return !state.busy && state.centivolts>0 && q[i+1].idleAfter(first)
        }
        if(invalid)return stop(0,"Нарушена последовательность обмена")
        // A held MP3 list adds one status immediately after the addressed
        // close. Verify it before matching the older list/detail sequence.
        // Never reinterpret a missing final status as a legacy success.
        if(session.reused){
            if(!checked || session.checkOnly==profile.canReadList)
                return stop(0,"Режим опроса не подтверждён")
            if(!session.checkOnly){
                val close=q.getOrNull(q.lastIndex-1)
                val tail=q.last()
                if(q.size>commands.size && close?.command==profile.closing && close.reply()=="*1" &&
                    tail.command=="*203" && profile.summary(q[listIndex].reply().orEmpty())!=null){
                    val idle=Mp3AdapterStatus.parse(tail.reply().orEmpty()+"\r")
                    if(session.completed && (idle==null || idle.busy || idle.centivolts<1000))
                        return stop(0,"Готовность адаптера не подтверждена")
                    q.removeAt(q.lastIndex)
                }else if(session.completed)return stop(0,"Нет подтверждения готовности адаптера после закрытия")
            }
        }
        // Old sessions close immediately. A newer session may insert
        // details from its own decoded list, in order, before that close.
        val details=mutableListOf<String>()
        var detailMismatch=false
        val after=listIndex+1
        val gm=profile==AddressedFaultProfile.GM
        val target=if(gm)"GM" else profile.name.removePrefix("ECU_")
        fun parseRecord(raw:String,code:String)=if(gm)AddressedFaultRead.gmRecord(raw,code)
            else ActrosRecordedDetails.record(profile,code,raw)
        if((gm || profile.fieldRequest!=null) && !session.checkOnly &&
            q.getOrNull(after)?.command?.startsWith("*608_")==true){
            val list=q[listIndex]
            if(list.command!=profile.request)return stop(listIndex,"Не подтверждён запрос списка $target")
            val rawList=list.reply().orEmpty()
            val wanted=if(gm){
                // v12 did not request 9714. Only accept its entire sequence.
                val old=AddressedFaultRead.gmRequests(rawList,include9714=false)
                if(q.drop(after).map{it.command}==old.map{it.second}+profile.closing)old
                else AddressedFaultRead.gmRequests(rawList)
            }else ActrosRecordedDetails.requests(profile,rawList)
            if(wanted.isEmpty())return stop(listIndex,"Нет соответствующих кодов $target")
            for((code,command) in wanted){
                val step=q.getOrNull(after) ?: return stop(listIndex,"Неполная запись подробностей $target")
                if(step.command!=command)return stop(listIndex,"Запрос подробностей не совпадает со списком $target")
                val raw=step.reply() ?: return stop(listIndex,step.reason())
                q.removeAt(after)
                if(raw=="*!"){
                    details.add("$target · подробности недоступны для "+code)
                    break
                }
                val record=parseRecord(raw,code)
                if(record==null){
                    val why="Ответ $target не соответствует коду "+code
                    // A matching, timely detail request returned a well-formed
                    // record for a DIFFERENT code in this validated list. The
                    // live reader stops here. Only the exact failed/cancelled
                    // tail can preserve the primary list and earlier details.
                    // A foreign command, malformed reply, extra exchange or
                    // claimed successful terminal never qualifies.
                    if(!session.failedOrCancelled || session.completed || q.size!=after ||
                        wanted.none{(other,_)->other!=code && parseRecord(raw,other)!=null})
                        return stop(listIndex,why)
                    detailMismatch=true
                    details.add(why+" · запись отброшена")
                    break
                }
                details.add(code+" · "+record)
            }
            if(!detailMismatch && (q.size!=commands.size || q.last().command!=profile.closing))
                return stop(listIndex,"Нарушена последовательность обмена $target")
        }
        val skipTail=q.size>commands.size
        if(skipTail){
            val observed=q[listIndex].reply()
            if(!idlePair(commands.size) || q[commands.lastIndex].reply()!="*1" ||
                observed==null || (observed!="*!" && !profile.undecodableList(observed)))
                return stop(0,"Нарушена последовательность обмена")
        }
        if(session.checkOnly && q.lastIndex>checkEnd)return stop(0,"Лишняя команда в проверке связи")
        for(i in 0 until listIndex){
            val step=q[i]
            if(step.command!=commands[i])return stop(i,"Команда не соответствует выбранному профилю")
            val raw=step.reply() ?: return stop(i,step.reason())
            when(step.command){
                "*203" -> {
                    val state=Mp3AdapterStatus.parse(raw+"\r") ?: return stop(i,step.reason())
                    if(state.centivolts<=0 || session.reused && state.centivolts<1000)return stop(i,"Напряжение не подтверждено")
                    if(state.busy!=(i==listIndex-1))return stop(i,if(state.busy)"Адаптер занят" else "Адаптер свободен")
                }
                plan?.query -> {
                    if(plan==null)return stop(i,step.reason())
                    if(!plan.accepts(raw))return stop(i,step.reason())
                    ecuIdentity=plan.identity(raw)
                    if(profile.fieldRequest!=null && ecuIdentity==null)return stop(i,"Исполнение блока не подтверждено")
                    if(i>4 && raw!=q[4].reply()){
                        val closed=idlePair(i+2) && q[i+1].command==plan.closing && q[i+1].reply()=="*1"
                        return stop(i,"Ответы блока различаются"+if(closed)". Сеанс закрыт, адаптер свободен" else "")
                    }
                }
                else -> {
                    val expected=when(i){0->"*CDP+";1->"*3201";4+(plan?.copies ?: 1)->if(checked)"*1" else "*2";else->"*2"}
                    if(raw!=expected)return stop(i,step.reason())
                }
            }
            if(session.checkOnly && i==checkEnd){
                if(!session.completed)return stop(i,"Итог сеанса не подтверждён")
                if(count>=256){skipped++;return}
                count++
                addressed.add("$source · "+profile.label+times()+
                    "\nБлок ответил. Закрытие подтверждено. Адаптер свободен."+
                    "\nСписок ошибок не запрашивался.")
                onBlock?.invoke(MiniScanBlock(profile.name,profile.screenName,emptyList(),
                    complete=false,linkOnly=true,responded=true,ecuIdentity=ecuIdentity))
                return
            }
            if(i==q.lastIndex)return stop(i,"Следующая отправка не подтверждена")
        }
        for(i in listIndex..minOf(q.lastIndex,commands.lastIndex))if(q[i].command!=commands[i])
            return stop(i,"Команда не соответствует выбранному профилю")
        val list=q[listIndex]
        val observed=list.reply() ?: return stop(listIndex,list.reason())
        val closing=q.getOrNull(listIndex+1)
        if(closing==null && observed!="*!" && observed!="*255"){
            val decoded=profile.summary(observed)!=null
            // A fully validated nonempty reply may have reached the phone
            // before a failed/cancelled session could send its close. Keep
            // these observed codes as partial evidence, not a closed list.
            // No such recovery for an empty list, an unknown terminal or a
            // contradictory successful terminal without the close.
            val partial=session.failedOrCancelled && !session.completed && decoded &&
                profile.screenCodes(observed).isNotEmpty()
            if(!partial)return stop(listIndex,if(!decoded)"Формат списка не подтверждён"
                else "Нет записи об отправке закрытия")
        }
        val end=when{
            skipTail -> "Сеанс закрыт, адаптер свободен. Блок пропущен."
            closing==null -> "Закрытие не подтверждено · нет записи об отправке закрытия"
            closing.reply()=="*1" && !session.completed -> "Получен ответ на закрытие, итог сеанса не подтверждён"+closing.timing()
            closing.reply()=="*1" -> "Закрытие подтверждено"+closing.timing()
            else -> "Закрытие не подтверждено · "+closing.reason()+closing.timing()
        }
        val complete=session.completed && closing?.reply()=="*1"
        record(source,profile,list.frame,observed,
            (if(checked)"\nПредварительный опрос завершён"+times() else "")+"\nСписок ошибок"+list.timing()+details.joinToString(""){"\n"+it}+"\n"+end,
            complete=complete)
        // screenCodes alone returns an empty list for malformed replies too.
        // An interrupted session can establish observed codes, never a zero.
        if(onBlock!=null && (session.completed || session.failedOrCancelled) &&
            profile.summary(observed,complete)!=null){
            val codes=profile.screenCodes(observed)
            if(complete || codes.isNotEmpty())
                onBlock(MiniFaultOrigins.actros(MiniScanBlock(profile.name,profile.screenName,codes,complete,ecuIdentity=ecuIdentity),profile))
        }
    }

    fun boundary(usb:String) { current.remove(usb) }
    fun relevant(command:String)=command in byCommand || command in lists || prefixes.keys.any { command.startsWith(it) }
    fun pair(usb:String,command:String,reply:String,frame:Int) {
        // The entire Bluetooth session (including 17/57 details) is
        // validated once in summarize. Never count its isolated USB pairs.
        if(usb.startsWith("SPP №"))return
        val selected=byCommand[command]
        if(selected!=null){
            boundary(usb)
            if(command !in lists){
                record("USB $usb",selected,frame,reply)
                return
            }
        }
        val ecu=lists[command]
        if (ecu!=null) {
            boundary(usb)
            val snapshot=RecordedDtcListComparison.parse("18",reply)
            if (snapshot==null || count>=256) {
                skipped++
                return
            }
            val list=ListRead(frame,snapshot.records.mapValues { it.value.single() })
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
            else -> { list.confirmed[code]=frame
                "эхо и состояние совпали · TX $frame" + (Mp3RecordedFaultSeries.possibleTime(b.takeLast(4))
                ?.let { " · возможная отметка $it без года и часового пояса" } ?: "") }
        }
    }
    fun rows():List<String> = buildList {
        addAll(intervals.rows())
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
        // Same raw identifier need not denote the same fault at another ECU.
        val matches=linkedMapOf<Pair<String,String>,MutableMap<String,MutableList<String>>>()
        for ((key,reads) in history) {
            val device=key.substringBeforeLast(" · ЭБУ ")
            val address=key.substringAfterLast(" · ЭБУ ")
            for (read in reads) for ((code,frame) in read.confirmed) {
                val group=matches.getOrPut(device to code){ linkedMapOf() }
                group.getOrPut(address){ mutableListOf() }.add(
                    hex(read.codes.getValue(code))+" (TX ${read.frame} → $frame)")
            }
        }
        for ((key,group) in matches) if (group.size>1) {
            add("USB ${key.first} · одинаковые байты ${key.second} на разных ЭБУ\n"+
                group.entries.joinToString("\n"){ (address,items) ->
                    "ЭБУ $address · состояние "+items.joinToString()
                }+"\nЗначение кода зависит от блока. Ошибки учтены раздельно.")
        }
        if (skipped>0) add("Не включено пар без однозначной привязки или сверх лимита · $skipped")
    }
}
