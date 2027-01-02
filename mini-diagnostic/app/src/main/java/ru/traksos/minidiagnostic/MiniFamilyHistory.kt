package ru.traksos.minidiagnostic

/** Decode only a local, single-session recording. The readers below receive
 * a memory-only link that matches requests to actual confirmed transmissions. */
internal object MiniFamilyHistory {
    private val header=Regex("START UTC_EPOCH_MS=[0-9]{1,19} MODE=(scaniaS6|knorrTebs|wabcoTebs|btBench)")
    private val byteText=Regex("[0-9A-Fa-f]{2}")
    // Legacy Scania/Knorr uses 5 s. New Scania passes share the live window
    // starting after port.send returns. TX_OK is the closest recorded
    // boundary (before its fsync). Use it conservatively for replay:
    // an archive at/after the recorded budget cannot prove a timely
    // complete reply. This does not claim that the original live read failed.
    private const val VEHICLE_REPLY_WINDOW_MS=5000L

    private fun ascii(hex:String):String {
        require(hex.length in 2..12287)
        return buildString {
            for(token in hex.split(' ')){
                require(byteText.matches(token))
                val n=token.toInt(16)
                require(n==13 || n in 32..126)
                append(n.toChar())
            }
        }
    }

    private class Recording(private val mode:String) {
        private val frames=mutableListOf<Pair<String,String>>()
        private var position=0
        var info=false
        var target:String?=null
        var visReserve=false
        var pass=ScaniaS6.Pass.ARCHIVE
        val seven get()=pass==ScaniaS6.Pass.SEVEN
        var btProfile:CdpBtBenchProfile?=null
        var isolatedConfirmed=false
        var terminal=""
        var vehicle=""
        var valid=false
        var connected=false
        val consumed get()=position==frames.size

        fun read(lines:Iterator<String>){
            var last=-1L
            var request:String?=null
            var sent=false
            var sentAt=0L
            val response=StringBuilder()
            fun flush(){
                val cmd=request ?: return
                require(sent && response.length>1 && response.last()=='\r')
                frames.add(cmd to response.dropLast(1).toString())
                request=null
                response.clear()
                sent=false
            }
            for(line in lines){
                require(line.length in 1..16384 && line.none{it.isISOControl()} && terminal.isEmpty())
                val fields=line.split(' ',limit=3)
                require(fields.size==3)
                val time=fields[0].toLong()
                require(time>=0 && time>=last)
                last=time
                val data=fields[2]
                when(fields[1]){
                    "EVENT" -> when(data){
                        "BT_BENCH_ISOLATED_CONFIRMED" -> {
                            require(mode=="btBench" && !isolatedConfirmed && !connected && request==null && frames.isEmpty())
                            isolatedConfirmed=true
                        }
                        "KNORR_IDENTIFY_ONLY" -> {
                            require(mode=="knorrTebs" && !info && frames.isEmpty() && request==null)
                            info=true
                        }
                        "SPP_CONNECTED" -> { require(!connected); connected=true }
                        "TX_OK" -> { require(request!=null && !sent); sent=true; sentAt=time }
                        "SPP_DISCONNECTED","TX_FAILED" -> error("interrupted")
                        else -> {
                            require(data.matches(Regex("[A-Z0-9_]{1,64}")))
                            if(data.startsWith("BT_BENCH_PROFILE_")){
                                require(mode=="btBench" && isolatedConfirmed && !connected && btProfile==null && request==null && frames.isEmpty())
                                btProfile=CdpBtBenchProfile.entries.singleOrNull{data=="BT_BENCH_PROFILE_"+it.name} ?: error("unknown bench profile")
                            }
                            if(data=="S6_VIS_RESERVE_1C"){
                                require(mode=="scaniaS6" && pass==ScaniaS6.Pass.TRUCK && !visReserve &&
                                    (target==null || target=="1E") && connected && request==null &&
                                    frames.lastOrNull()==("*608_1A_80" to "*255"))
                                visReserve=true
                            }
                            if(data=="S6_GROUP_PGR7"){
                                require(mode=="scaniaS6" && connected && pass==ScaniaS6.Pass.ARCHIVE && target==null && request==null && frames.isEmpty())
                                pass=ScaniaS6.Pass.SEVEN
                            }else if(data.startsWith("S6_PASS_")){
                                require(mode=="scaniaS6" && connected && pass==ScaniaS6.Pass.ARCHIVE && target==null && request==null && frames.isEmpty())
                                pass=ScaniaS6.Pass.valueOf(data.removePrefix("S6_PASS_"))
                                require(pass!=ScaniaS6.Pass.ARCHIVE && !seven)
                            }
                            if(data.startsWith("S6_TARGET_")){
                                require(!seven)
                                val address=data.removePrefix("S6_TARGET_")
                                require(mode=="scaniaS6" && connected && target==null && request==null && frames.isEmpty() && ScaniaS6.acceptsAddress(address))
                                target=address
                            }
                        }
                    }
                    "TX_ATTEMPT" -> {
                        require(connected)
                        val cmd=ascii(data)
                        // The recorded trailer check can go straight to close
                        // after 35 s without bytes. Never infer a reply or an ECU.
                        if((mode=="wabcoTebs" || (mode=="btBench" && btProfile?.next=="*606T")) && request=="*606T" && sent && response.isEmpty() &&
                            cmd==(if(mode=="btBench")btProfile?.closing+"\r" else "*607\r") && time-sentAt>=35_000L){
                            frames.add("*606T" to "")
                            request=null
                            sent=false
                        }else flush()
                        require(cmd.endsWith('\r') && cmd.count{it=='\r'}==1)
                        request=cmd.dropLast(1)
                    }
                    "RX" -> {
                        require(sent && request!=null && !response.endsWith("\r"))
                        if(mode=="wabcoTebs")
                            require(time-sentAt < if(request=="*606T")35000L else VEHICLE_REPLY_WINDOW_MS)
                        if(mode=="scaniaS6")
                            require(time-sentAt<MiniScaniaRead.timeoutMs(pass,requireNotNull(request)))
                        if(mode=="knorrTebs")
                            require(time-sentAt<VEHICLE_REPLY_WINDOW_MS)
                        response.append(ascii(data))
                        require(response.length<=4097 && response.indexOf("\r").let{it<0 || it==response.lastIndex})
                        if(response.last()=='\r')flush()
                    }
                    "END" -> {
                        val ending=data.substringBefore(' ')
                        require(ending.matches(Regex("[A-Z0-9_]{1,64}")))
                        // A write may fail after TX_ATTEMPT but before TX_OK, or
                        // after TX_OK before the reply terminator. Never promote
                        // that tail to a frame. Only an explicit failure/cancellation
                        // may preserve the previously validated, closed prefix.
                        if(mode=="scaniaS6" && ending in setOf("FAILED","CANCELLED") &&
                            request!=null && !response.endsWith("\r")){
                            require(if(sent) response.isEmpty() || response[0]=='*' else response.isEmpty())
                            request=null
                            response.clear()
                            sent=false
                        }else flush()
                        terminal=ending
                        vehicle=data.substringAfter(" | SELECTED ","").take(170)
                    }
                    else -> error("bad row")
                }
            }
            flush()
            valid=terminal.isNotEmpty()
        }

        fun next(command:String):String {
            val frame=frames.getOrNull(position) ?: error("incomplete")
            check(frame.first==command)
            position++
            return frame.second
        }
    }

    /** Replayed scope is transient, never written into the original journal.
     * Raw records remain observable when the tail is damaged; references
     * need a strictly parsed connected recording and a closed block. */
    data class ScaniaArchive(val blocks:List<MiniScanBlock>,val fullyReplayed:Boolean,
        val clean:Boolean,val safeScope:Boolean,val adapterNoData:Int,
        val terminal:String,val vehicle:String,val connected:Boolean){
        fun reference(row:MiniScanBlock):String? =
            row.oemReference.takeIf{safeScope && row.responded && row.complete}
        fun display(row:MiniScanBlock,raw:String)=miniOemCodeDisplay(raw,reference(row))
    }
    /** New sessions persist operator context before SPP; old recordings keep
     * their original terminal label. Metadata never changes wire replay scope. */
    private fun scaniaVehicle(log:String,legacy:String):String {
        val prefix=log.lineSequence().take(64).toList()
        val selection=MiniSelectedJournalContext.selected(prefix)
        return selection?.label ?: if(prefix.any{it.endsWith(" EVENT SELECTED_READ_V1")})"" else legacy
    }

    private fun replayScania(record:Recording,log:String):ScaniaArchive{
        val events=mutableListOf<String>()
        if(runCatching{ScaniaS6.targets(record.target,record.pass)}.isFailure)
            return ScaniaArchive(emptyList(),false,false,false,0,record.terminal,"",record.connected)
        val reply=if(record.pass==ScaniaS6.Pass.ARCHIVE)
            MiniScaniaRead.read(record.target,{record.next(it)},{events.add(it)}){_,_->}
        else MiniScaniaRead.replay(record.target,record.pass,{record.next(it)},{events.add(it)},record.visReserve)
        val replayed="S6_INTERRUPTED" !in events && events.any{it=="S6_COMPLETE" || it=="S6_PARTIAL"}
        val selected=MiniSelectedJournalContext.selected(log.lineSequence().take(64).toList())
        val validGroup=if(record.seven)selected?.mode=="SCANIA_PGR7" else selected?.mode!="SCANIA_PGR7"
        val safe=validGroup && record.connected && record.valid && log.endsWith("\n") &&
            record.terminal in setOf("SPP_CONNECTED","SPP_NO_ECU_DATA","FAILED","CANCELLED")
        val clean=safe && record.terminal=="SPP_CONNECTED" && replayed && record.consumed
        val noData=events.count{it.endsWith("_ADAPTER_NO_DATA_255")}
        val complete=clean || (safe && record.terminal=="SPP_NO_ECU_DATA" && record.consumed &&
            replayed && reply.outcome==MiniBenchOutcome.SPP_NO_ECU_DATA)
        return ScaniaArchive(reply.blocks,complete,clean,safe,noData,record.terminal,scaniaVehicle(log,record.vehicle),record.connected)
    }
    fun scania(log:String):ScaniaArchive? {
        val lines=log.removeSuffix("\n").lineSequence().iterator()
        if(!lines.hasNext() || header.matchEntire(lines.next())?.groupValues?.get(1)!="scaniaS6")return null
        val record=Recording("scaniaS6")
        runCatching { record.read(lines) }
        return replayScania(record,log)
    }

    fun rows(log:String):List<String> = review(log){}

    // One verified replay supplies both views of the same immutable log.
    internal fun review(log:String,onScania:(ScaniaArchive)->Unit):List<String>{
        val lines=log.removeSuffix("\n").lineSequence().iterator()
        val mode=(if(lines.hasNext())header.matchEntire(lines.next())?.groupValues?.get(1) else null)
            ?: return listOf("Некорректная запись","Ожидался один сеанс.")
        val record=Recording(mode)
        runCatching { record.read(lines) }
        if(mode=="btBench"){
            val profile=record.btProfile
            if(profile==null || !record.isolatedConfirmed)return listOf("Bluetooth · стенд","Выбор изолированного профиля не подтверждён.")
            val result=runCatching{CdpBluetoothBenchCheck.run(profile,true,{cmd,_->record.next(cmd)})}.getOrNull()
            val full=record.connected && record.valid && record.consumed && log.endsWith("\n") &&
                result!=null && record.terminal==result.outcome.name
            return if(full)result!!.lines(profile) else listOf(profile.title,"Изолированная проверка не подтверждена полностью. Ошибки не запрашивались; результат ЭБУ неизвестен.")
        }
        if(mode=="wabcoTebs"){
            val review=TrailerLinkReview()
            val result=runCatching { review.run { cmd->record.next(cmd) } }.getOrNull()
            val full=record.connected && record.valid && record.consumed && log.endsWith("\n") &&
                (record.terminal=="FAILED" || (result in setOf("NO_FRAME","REFUSED","UNCLASSIFIED") && record.terminal=="SPP_NO_ECU_DATA") || (result=="TRANSPORT_ACK" && record.terminal=="SPP_CONNECTED"))
            val detail=when {
                record.terminal=="CANCELLED" -> "Проверка отменена"
                result==null && record.connected && record.consumed -> review.interrupted()
                !full -> "Обмен не подтверждён полностью"
                result=="TRANSPORT_ACK" -> "Адаптер подтвердил обмен. Марка блока не установлена."
                result=="NO_FRAME" -> "За 35 секунд ответ не записан; адаптер подтвердил закрытие. Это не ноль ошибок."
                result=="REFUSED" -> "Получен отказ"
                result=="UNCLASSIFIED" -> "Получены данные без подтверждения блока"
                result=="BUSY" -> "Адаптер занят"
                result=="ADAPTER" -> "Адаптер не подтверждён"
                result=="SETUP_UNCONFIRMED" -> "Настройка канала не подтверждена"
                result=="CLOSE_UNCONFIRMED" -> review.interrupted()
                else -> "Обмен не подтверждён полностью"
            }
            val verified=if(full)listOfNotNull(review.channel(),review.measurements()) else emptyList()
            return listOf("WABCO TEBS E · проверка связи",
                (listOf(detail)+verified).joinToString("\n"),"Ошибки не запрашивались")
        }
        val clean=record.valid && log.endsWith("\n") && record.terminal=="SPP_CONNECTED"
        val output=mutableListOf<String>()
        val name=if(mode=="scaniaS6")"Scania" else "Knorr TEBS"
        var coverage:String?=null
        val complete=if(mode=="scaniaS6"){
            val archive=replayScania(record,log)
            onScania(archive)
            // A complete replay can still contain *255 or an unread list.
            // Count only closed, identified lists, never journal event labels.
            if(archive.fullyReplayed){
                val lists=archive.blocks.filter{it.listRead}
                if(lists.size<archive.blocks.size){
                    val result=if(lists.isEmpty())"Списки DTC не получены" else
                        miniBlockBoard(archive.blocks,archive.blocks.map{it.id to it.title},null,false,false).title
                    coverage=buildString {
                        append("$result · прочитано блоков ${lists.size}")
                        if(lists.isNotEmpty()){
                            append(" · записей DTC ${lists.sumOf{it.codes.size}}")
                            append(" · пустых списков ${lists.count{it.codes.isEmpty()}}")
                        }
                        append("\nАдресов в опросе · ${archive.blocks.size}. Состав оборудования зависит от комплектации.")
                    }
                }
            }
            for(row in archive.blocks){
                val id=row.id.removePrefix("S6_")
                val label=if(row.title.startsWith("ЭБУ "))row.title else "$id · "+row.title
                val note=when{
                    !row.responded -> "Идентификация не подтверждена"
                    row.codes.isNotEmpty() -> row.codes.joinToString("\n\n"){archive.display(row,it)}
                    !row.complete -> row.readNote ?: "Блок ответил · список не подтверждён полностью"
                    archive.clean -> "Получен пустой список"
                    archive.safeScope && archive.terminal in setOf("FAILED","CANCELLED") -> miniClosedEmpty
                    else -> "Отсутствие ошибок не подтверждено"
                }
                output.add("$label · $note")
            }
            if(archive.adapterNoData>0)output.add("Адаптер вернул *255 · адресов "+archive.adapterNoData+"; данные ЭБУ не получены, это не ноль ошибок.")
            archive.fullyReplayed
        }else{
            val values=mutableListOf<Int>()
            var variant=false
            val state=runCatching { KnorrRead.read({record.next(it)},values,{variant=true},object:KnorrRead.Live{
                override fun pause(millis:Int,identifying:Boolean){}
                override fun row(index:Int,value:Int){}
                override fun identity(hex:String){output.add("Идентификатор блока · "+hex)}
            },record.info) }.getOrNull()
            val done=clean && record.consumed && state in setOf("COMPLETE","EMPTY_MARKER")
            val identified=clean && record.consumed && state=="IDENTIFIED"
            if(variant)output.add("Другой идентификатор TEBS")
            if(values.isNotEmpty())output.add("Значения записей без расшифровки · "+values.joinToString())
            output.add(when{
                identified -> "Ошибки не запрашивались"
                done && state=="EMPTY_MARKER" -> "Получен маркер конца списка без записей"
                done -> "Список получен"
                state in setOf("ACCESS_DENIED","SESSION_REFUSED","REFUSED") -> "Отказ в чтении"
                state=="ID_UNKNOWN" -> "Исполнение блока не подтверждено"
                state=="BUSY" -> "Адаптер занят"
                state=="ADAPTER" -> "Адаптер не подтверждён"
                else -> "Полный список не подтверждён"
            })
            done || identified
        }
        val status=when{
            complete -> coverage ?: "Обмен завершён"
            record.terminal=="CANCELLED" -> "Сеанс отменён · данные частичные"
            !record.connected -> "Подключение не подтверждено"
            else -> "Сеанс не подтверждён полностью · данные частичные"
        }
        if(output.isEmpty())output.add("Нет подтверждённых списков")
        val vehicle=if(mode=="scaniaS6")scaniaVehicle(log,record.vehicle) else record.vehicle
        return listOf("$name · $status"+vehicle.takeIf{it.isNotBlank()}?.let{"\nВыбор · $it"}.orEmpty())+output
    }
}
