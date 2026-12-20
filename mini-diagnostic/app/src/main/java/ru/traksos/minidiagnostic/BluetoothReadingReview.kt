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
    fun rows(log:String):List<String>{
        val out=mutableListOf<String>()
        val mp=log.lineSequence().firstOrNull()?.endsWith(" MODE=mp3snapshot")==true
        if(mp && log.lineSequence().any{it.endsWith(" EVENT MP3_PRECHECK") || it.endsWith(" EVENT MP3_CHECK_ONLY")}){
            // Apply the same full-session checks as the export. Never publish
            // an isolated list from a log with a failed preliminary stage.
            val history=UsbFaultHistory()
            val wrapper="TRAKSOS AUTOCOM JOURNAL v1\n--- SESSION 00000000-0000-0000-0000-000000000001.log ---\n"
            val rows=runCatching {
                MiniSppArchive.read((wrapper+log).byteInputStream(),{},history::beginAddressed){name,tx,line,us,bytes->
                    history.sppChunk(name,tx,line,bytes,us)
                }
                history.finishSpp()
                history.rows()
            }.getOrNull().orEmpty()
            return rows.ifEmpty{listOf("Предварительный опрос · обмен не подтверждён")}
        }
        var block:Mp3Snapshot?=null
        var faults:AddressedFaultProfile?=null
        var tx=""
        var rx=""
        var sent=false
        var end="Окончание сеанса не записано"
        var last=""
        // A CR can be followed by extra bytes in a separate SPP read. Do not
        // publish a list before the next TX or END bounds the whole exchange.
        var badList=false
        var profileSeen=false
        var listProfile:AddressedFaultProfile?=null
        fun finishList(boundary:String,data:String){
            val selected=listProfile?:return
            listProfile=null
            // The live driver can see pending input during the silence guard
            // without reading it. In that case END FAILED alone must not validate RX.
            val accepted=if(boundary=="TX_ATTEMPT")fromHex(data)==selected.closing+"\r"
                else data.substringBefore(' ')=="SPP_CONNECTED"
            val result=when {
                !sent || badList || !rx.endsWith("\r") || rx.count{it=='\r'}!=1 ->
                    "Список не подтверждён · неполный или неоднозначный обмен"
                rx=="*!\r"->"Отказ при чтении списка"
                rx=="*255\r"->"Промежуточный ответ. Список не подтверждён."
                !accepted->"Приём списка не подтверждён драйвером"
                else->selected.summary(rx.dropLast(1))?:"Неподтверждённый формат списка"
            }
            out.add(result)
        }
        for(line in log.lineSequence()){
            val v=line.split(" ",limit=3)
            if(v.size!=3){if(listProfile!=null && line.isNotBlank())badList=true;continue}
            val data=v[2]
            if(v[1]=="TX_ATTEMPT" || v[1]=="END")finishList(v[1],data)
            when(v[1]){
                "END"-> { end=when(data.substringBefore(' ')){
                    "SPP_CONNECTED"->"Сеанс завершён"
                    "CANCELLED"->"Сеанс отменён"
                    else->"Сеанс не завершён успешно"
                }; break }
                "TX_ATTEMPT"->{
                    val wire=fromHex(data)
                    tx=wire?.removeSuffix("\r").orEmpty()
                    listProfile=faults?.takeIf{wire==it.request+"\r"}
                    badList=false
                    sent=false
                    rx=""
                    last=when{
                        tx==faults?.request->"Список ошибок"
                        tx.startsWith("*608V00_")->"Запрос PGN "+tx.removePrefix("*608V00_").replace("_","")
                        tx.contains("_22_1D_")->"Группа 1D"+tx.substringAfter("_22_1D_").take(2)
                        tx.contains("_21_03")->"Идентификация 2103"
                        else->last
                    }
                }
                "RX"->if(mp && tx.isNotEmpty()){
                    val limit=if(listProfile!=null)256 else 96
                    val part=fromHex(data,limit)
                    if(!sent || part==null || rx.length+part.length>limit){badList=true;tx="";continue}
                    rx+=part
                    if(listProfile==null && rx.endsWith("\r")){
                        mpRow(block,tx,rx)?.let{out.add(it)}
                        tx=""
                    }
                }
                "EVENT"->when{
                    data=="TX_OK"->{if(sent)badList=true;sent=true}
                    mp && data.startsWith("MP3_FAULTS_")->{
                        if(profileSeen)badList=true
                        faults=if(profileSeen)null else AddressedFaultProfile.entries.singleOrNull { it.name==data.removePrefix("MP3_FAULTS_") }
                        profileSeen=true
                    }
                    data.startsWith("MP3_SNAPSHOT_")->block=Mp3Snapshot.values().find{it.name==data.removePrefix("MP3_SNAPSHOT_")}
                    data.startsWith("J1939_ROUTE_")->out.add("Маршрут "+data.removePrefix("J1939_ROUTE_"))
                    data.startsWith("J1939_SNAPSHOT_V1 ")->{
                        val row=data.substringAfter(' ')
                        if(row.startsWith("EXTRA ")){out.add(row.drop(6));continue}
                        val fields=row.split(' ').associate{it.substringBefore('=') to it.substringAfter('=')}
                        val state=fields["STATUS"]
                        if(row.startsWith("SERIES_END")){out.add("Серия · "+state+" · получено "+fields["COUNT"]);continue}
                        val head=listOfNotNull(fields["ROUTE"],fields["SAMPLE"]?.let{"Замер $it"},fields["REQUESTED_PGN"]?.let{"PGN $it"},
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
        if(listProfile!=null)out.add("Список не подтверждён · обрыв журнала")
        if(!mp && !log.contains(" EVENT J1939_SNAPSHOT_V1 EXTRA ")){
            val recovered=mutableListOf<String>()
            var count=0
            ArchiveSignals.replay(log){pgn,sa,payload->
                if(sa==0 && payload.size==8){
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
                out.add("Пересчёт из RX · SA 00 · первые ${minOf(20,count)} из $count ответов. Профиль по запросу, марка не подтверждена.")
                out.addAll(recovered)
            }
        }
        out.addAll(0,LinkStages.rows(log))
        if(out.isEmpty())out.add("Нет расшифрованных параметров в журнале")
        val prefix=if(faults!=null)"MP3 · список ошибок · "+faults?.label else if(mp)"MP3 · "+(block?.label?:"блок неизвестен") else "J1939"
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
