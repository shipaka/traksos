package ru.traksos.minidiagnostic

internal object BluetoothReadingReview {
    private val signals=MiniJ1939Parameters.signals.associateBy{it.spn}
    private val names by lazy { TruckSystem.values().flatMap{MiniParameterCatalog.graphs(it)}.flatMap{it.channels}.associateBy{it.id} }
    private val status=mapOf("INVALID" to "Неверный формат","NO_DATA" to "Нет данных",
        "ADAPTER_ERROR" to "Отказ адаптера","NO_DM1_MATCH" to "Источник не совпал с DM1",
        "NOT_OBSERVED" to "Ответ не записан","SKIPPED_LIMIT" to "Достигнут лимит журнала")
    private fun fromHex(raw:String,maxBytes:Int=96):String? {
        if(raw.length !in 2 until (3*maxBytes))return null
        return raw.split(" ").map { if(it.length!=2 || it.any{c->c !in "0123456789abcdefABCDEF"})return null else (it.toIntOrNull(16)?:return null).toChar() }.joinToString("")
    }
    fun rows(log:String):List<String> = localResult(log).first

    internal fun localResult(log:String):Pair<List<String>,MiniScanBlock?>{
        val header=log.lineSequence().firstOrNull().orEmpty()
        val mp=header.endsWith(" MODE=mp3snapshot")
        if(mp && log.lineSequence().any{it.contains(" EVENT MP3_FAULTS_") || it.endsWith(" EVENT MP3_PRECHECK") || it.endsWith(" EVENT MP3_CHECK_ONLY")}){
            // Apply the same full-session checks as the export. Never publish
            // an isolated list from a log without the selected ECU and full wire sequence.
            if(log.contains("--- SESSION ") || log.contains("TRAKSOS AUTOCOM JOURNAL v1"))
                return listOf("Ожидался один локальный сеанс") to null
            val history=UsbFaultHistory()
            val wrapper="TRAKSOS AUTOCOM JOURNAL v1\n--- SESSION 00000000-0000-0000-0000-000000000001.log ---\n"
            val result=runCatching {
                MiniSppArchive.read((wrapper+log).byteInputStream(),{},history::beginAddressed){name,tx,line,us,bytes->
                    history.sppChunk(name,tx,line,bytes,us)
                }
                var block:MiniScanBlock?=null
                history.finishLocalSpp{block=it}
                history.rows() to block
            }.getOrNull()
            val verified=result?.first.orEmpty().ifEmpty{listOf("Адресный опрос · обмен не подтверждён")}
            val stages=LinkStages.rows(log,includeStatus=true)
            if(stages.isEmpty())return verified to result?.second
            val details="Этапы обмена · отдельные пары из журнала. Зажигание не определено.\n"+stages.joinToString("\n")
            // Keep each addressed session together in the local history.
            return (verified.dropLast(1) + (verified.last()+"\n"+details)) to result?.second
        }
        return otherRows(log,header,mp) to null
    }

    private fun otherRows(log:String,header:String,mp:Boolean):List<String>{
        val out=mutableListOf<String>()
        if(header.endsWith(" MODE=scaniaS6") || header.endsWith(" MODE=knorrTebs") || header.endsWith(" MODE=wabcoTebs") || header.endsWith(" MODE=btBench"))
            return MiniFamilyHistory.rows(log)
        if(header.endsWith(" MODE=addressedblocked")){
            val lines=log.lineSequence().filter{it.isNotEmpty()}.take(3).toList()
            val selected=MiniSelectedJournalContext.blocked(lines)
            return if(selected==null)listOf("Ограничение диагностики","Неполная или неверная запись.")
                else listOf("Ограничение диагностики",selected,"Запрос не отправлялся. Результат ЭБУ неизвестен.")
        }
        val field=header.endsWith(" MODE=fieldRead")
        val obd=header.endsWith(" MODE=obdCan")
        var protocol=if(field)"Опрос блока" else "Автопоиск CAN"
        val pilot=header.endsWith(" MODE=j1939pilot")
        var block:Mp3Snapshot?=null
        var tx=""
        var rx=""
        var sent=false
        var end="Окончание сеанса не записано"
        var last=""
        for(line in log.lineSequence()){
            val v=line.split(" ",limit=3)
            if(v.size!=3)continue
            val data=v[2]
            when(v[1]){
                "END"-> { end=when(data.substringBefore(' ')){
                    "SPP_CONNECTED"->"Сеанс завершён"
                    "CANCELLED"->"Сеанс отменён"
                    else->"Сеанс не завершён успешно"
                }; break }
                "TX_ATTEMPT"->{
                    val wire=fromHex(data)
                    tx=wire?.removeSuffix("\r").orEmpty()
                    sent=false
                    rx=""
                    last=when{
                        tx.startsWith("*608V00_")->"Запрос PGN "+tx.removePrefix("*608V00_").replace("_","")
                        tx.contains("_22_1D_")->"Группа 1D"+tx.substringAfter("_22_1D_").take(2)
                        tx.contains("_21_03")->"Идентификация 2103"
                        else->last
                    }
                }
                "RX"->if(mp && tx.isNotEmpty()){
                    val limit=96
                    val part=fromHex(data,limit)
                    if(!sent || part==null || rx.length+part.length>limit){tx="";continue}
                    rx+=part
                    if(rx.endsWith("\r")){
                        mpRow(block,tx,rx)?.let{out.add(it)}
                        tx=""
                    }
                }
                "EVENT"->when{
                    data=="TX_OK"->sent=true
                    obd && data=="OBD614_YMZ_J1939"->protocol="ЯМЗ · J1939"
                    obd && data=="OBD614_YMZ_DM1_OK"->out.add("Получен ответ на запрос активных ошибок")
                    obd && data=="OBD614_YMZ_DM1_INCOMPLETE"->out.add("Список активных ошибок не подтверждён")
                    obd && data=="OBD614_PID00_OK"->protocol="Двигатель · OBD"
                    obd && data.matches(Regex("OBD614_STORED_[0-9]{1,3}"))->out.add("Сохранённые коды · "+data.substringAfterLast('_'))
                    obd && data.matches(Regex("OBD614_PENDING_[0-9]{1,3}"))->out.add("Ожидающие коды · "+data.substringAfterLast('_'))
                    obd && data.matches(Regex("OBD614_PERMANENT_[0-9]{1,3}"))->out.add("Постоянные коды · "+data.substringAfterLast('_'))
                    obd && data=="OBD614_PERMANENT_INCOMPLETE"->out.add("Постоянные ошибки не проверены")
                    field && data=="VOLVO_CABLE_POWER_CONFIRMED"->protocol="Volvo · опрос блока"
                    field && data=="VOLVO_TABLE_CODES"->out.add("Получены коды блока")
                    field && data=="VOLVO_TABLE_EMPTY"->out.add("Получен пустой список блока")
                    data.startsWith("MP3_SNAPSHOT_")->block=Mp3Snapshot.values().find{it.name==data.removePrefix("MP3_SNAPSHOT_")}
                    pilot && data=="J1939_EOBD_SEARCH_12S"->out.add("Способ 2 · поиск Autocom · до 12 секунд на этап")
                    pilot && data=="J1939_ROUTE_"+CdpJ1939Eobd.RESULT_KEY->out.add(CdpJ1939Eobd.LABEL)
                    pilot && data=="J1939_SYNC_BLOCKED"->out.add("Готовность Autocom не подтверждена. Опрос не начат.")
                    pilot && data=="J1939_SPP_WAIT_SYNC"->out.add("Перед следующим запуском нужна проверка готовности Autocom.")
                    pilot && data=="J1939_FAILURE_"+CdpJ1939Eobd.RESULT_KEY+"_EOBD_OTHER_PROTOCOL"->out.add("Выбран другой протокол. DM1 не запрашивался.")
                    pilot && data=="J1939_FAILURE_"+CdpJ1939Eobd.RESULT_KEY+"_EOBD_NOT_FOUND"->out.add("Autocom не назвал протокол. DM1 не запрашивался.")
                    pilot && data==MiniGenericJ1939.journalEvent->out.add(MiniGenericJ1939.journalLabel)
                    pilot && data.startsWith("J1939_CANDIDATE_")->CdpJ1939Route.entries.find{it.name==data.removePrefix("J1939_CANDIDATE_")}?.let{out.add("Кандидат по DM1 · "+it.label)}
                    pilot && data.startsWith("J1939_SKIPPED_")->CdpJ1939Route.entries.find{it.name==data.removePrefix("J1939_SKIPPED_")}?.let{out.add("Пропущена вторая скорость · "+it.label)}
                    data.startsWith("J1939_ROUTE_")->out.add("Маршрут "+data.removePrefix("J1939_ROUTE_"))
                    data.startsWith("J1939_SNAPSHOT_V1 ")->{
                        val row=data.substringAfter(' ')
                        if(row.startsWith("DTC ")){
                            if(pilot)out.add(J1939DtcSnapshotLog.render(row)?:"Некорректная запись расшифровки DTC; см. RX журнала")
                            continue
                        }
                        if(row.startsWith("EXTRA ")){out.add(row.drop(6));continue}
                        val fields=row.split(' ').associate{it.substringBefore('=') to it.substringAfter('=')}
                        val state=fields["STATUS"]
                        if(row.startsWith("PAIRED_SERIES_END")){out.add("Топливо и воздух · "+state+" · ответов "+fields["COUNT"]+" из 10");continue}
                        if(row.startsWith("SERIES_END")){out.add("Серия · "+state+" · получено "+fields["COUNT"]);continue}
                        val head=listOfNotNull(fields["ROUTE"],fields["SAMPLE"]?.let{"Замер $it"},
                            fields["PAIR_CYCLE"]?.let{"Цикл $it"},fields["OFFSET_MS"]?.takeIf{fields["PAIR_CYCLE"]!=null}?.let{"+$it мс"},
                            fields["REQUESTED_PGN"]?.let{"PGN $it"},
                            fields["SA"]?.toIntOrNull()?.let{"SA "+it.toString(16).uppercase().padStart(2,'0')}).joinToString(" · ")
                        if(state=="CANDIDATE"){
                            val values=fields.mapNotNull{(key,value)->
                                if(!key.startsWith("SPN"))return@mapNotNull null
                                val spn=key.drop(3).toIntOrNull()?:return@mapNotNull null
                                val name=if(spn==4154) "Добавка к моменту" else signals[spn]?.let{names[it.channel]?.title}?:"Показание"
                                val number=value.substringBefore('[')
                                val unit=value.substringAfter('[',"").substringBefore(']').replace('_',' ')
                                "SPN $spn · $name · "+if(number=="NA")"недоступно" else "$number $unit"
                            }
                            out.add((listOf(head)+values).joinToString("\n"))
                        }else if(state=="DATA"){
                            val missing=fields["EMPTY_SEGMENTS"]?.toIntOrNull()?:0
                            if(missing>0)out.add("$head · пустых ответов $missing")
                        }else out.add(head+" · "+(status[state]?:state.orEmpty()))
                    }
                }
            }
        }
        if(!mp && !obd && !field && !log.contains(" EVENT J1939_SNAPSHOT_V1 EXTRA ")){
            val recovered=mutableListOf<String>()
            var count=0
            ArchiveSignals.replay(log){pgn,sa,payload->
                if(pgn==65271 && payload.size==8){
                    // VEP1 is standard, and replay already matched this SA to DM1.
                    count++
                    if(count<=20){
                        val raw=(listOf(sa)+payload.map{it.toInt() and 255}).joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
                        recovered.addAll(ExtraSnapshot.STANDARD.decode(pgn,raw,setOf(sa)).orEmpty())
                    }
                }else if(sa==0 && payload.size==8){
                    val profile=listOf(ExtraSnapshot.ENGINE,ExtraSnapshot.SCANIA).firstOrNull{pgn in it.keys}
                    if(profile!=null){
                        count++
                        if(count<=20){
                            val raw="00 "+payload.joinToString(" "){(it.toInt() and 255).toString(16).padStart(2,'0')}
                            recovered.addAll(profile.decode(pgn,raw,setOf(0)).orEmpty())
                        }
                    }
                }
            }
            if(recovered.isNotEmpty()){
                out.add("Пересчёт из RX · первые ${minOf(20,count)} из $count ответов. Профиль по запросу, марка не подтверждена.")
                if(recovered.any{it.startsWith("PGN 65271 · ")})out.add("Питание по данным ЭБУ в момент записи. Положение ключа неизвестно.")
                out.addAll(recovered)
            }
        }
        out.addAll(0,LinkStages.rows(log))
        if(out.isEmpty())out.add("Нет расшифрованных параметров в журнале")
        val prefix=if(mp)"MP3 · "+(block?.label?:"блок неизвестен") else if(field || obd)protocol else "J1939"
        return listOf(prefix+"\n"+end+if(last.isEmpty())"" else "\nПоследняя попытка · $last")+out
    }
    private fun mpRow(m:Mp3Snapshot?,tx:String,rx:String):String?{
        if(tx=="*203"){
            return Mp3AdapterStatus.parse(rx)?.display() ?: "Статус CDP+ не распознан"
        }
        if(m==null || !tx.startsWith("*608_") || !tx.contains("_"+m.addr+"_F2_"))return null
        if(tx=="*608_87_"+m.addr+"_F2_21_03_FF_FF_FF_FF_FF"){
            if(rx=="*!\r")return "2103 · адаптер отказал при идентификации блока "+m.addr
            val v=rx.removeSuffix("\r").removePrefix("*").split(" ").mapNotNull{it.toIntOrNull()}
            if(!rx.matches(Regex("""\*[0-9]{1,3}( [0-9]{1,3}){6}\r""")) || v.take(2)!=listOf(97,3) || v.any{it !in 0..255})
                return "2103 · ответ не распознан"
            val key=m.name+" "+m.addr+" · 2103"
            val hex=v.drop(2).joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
            return "$key · $hex\n"+BrandParameterCalc.decode(key,hex)
        }
        val group=m.groups.firstOrNull{tx.contains("_22_1D_0"+it)}?:return null
        val key=m.name+" "+m.addr+" · 1D0"+group
        val a=rx.removeSuffix("\r").removePrefix("*").split(" ").mapNotNull{it.toIntOrNull()}
        if(!rx.matches(Regex("""\*[0-9]{1,3}( [0-9]{1,3}){6}\r""")) || a.take(3)!=listOf(98,29,group) || a.any{it !in 0..255})return "$key · ответ не распознан"
        val hex=a.drop(3).joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
        return "$key · $hex\n"+BrandParameterCalc.decode(key,hex)
    }
}
