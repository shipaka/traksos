package ru.traksos.minidiagnostic

/** One request chain per address. Publish codes as soon as received, but a
 * successful empty list needs the matching end-of-session reply as well. */
internal object MiniScaniaRead {
    // The R16 pass marker distinguishes the longer ECU window from old captures.
    fun timeoutMs(pass:ScaniaS6.Pass,command:String):Long =
        if(pass!=ScaniaS6.Pass.ARCHIVE && pass!=ScaniaS6.Pass.SEVEN && command.startsWith("*608_"))12000L else 5000L

    // One 10-byte manufacturer record per code. Do not infer activity from undocumented bytes.
    fun records(raw:String):List<String>? {
        val codes=ScaniaS6.decode(raw) ?: return null
        val data=ScaniaS6.payload(raw,"*87 ") ?: return null
        return codes.mapIndexed{i,code->
            code+"\nЗапись HEX "+(1+i*10..10+i*10).joinToString(" "){
                (data[it].toInt() and 255).toString(16).uppercase().padStart(2,'0')
            }
        }
    }
    fun supported(vehicle:MiniSelectedRead?):Boolean = vehicle!=null &&
        ScaniaS6.supports(vehicle.make,vehicle.model,vehicle.year)

    fun read(only:String?, link:ScaniaS6.Link, event:(String)->Unit,
             update:(MiniScanBlock,String)->Unit):MiniBenchResult {
        // Compatibility with old exported captures only. Live callers specify a pass.
        return run(only,ScaniaS6.Pass.ARCHIVE,link,event,update)
    }
    fun readScope(only:String?,seven:Boolean,link:ScaniaS6.Link,event:(String)->Unit,
                  update:(MiniScanBlock,String)->Unit):MiniBenchResult =
        run(only,if(seven)ScaniaS6.Pass.SEVEN else ScaniaS6.Pass.ARCHIVE,link,event,update)

    fun live(only:String?,pass:ScaniaS6.Pass,link:ScaniaS6.Link,event:(String)->Unit,
             update:(MiniScanBlock,String)->Unit):MiniBenchResult {
        require(pass!=ScaniaS6.Pass.ARCHIVE)
        return run(only,pass,link,event,update,visEnabled=true)
    }
    fun replay(only:String?,pass:ScaniaS6.Pass,link:ScaniaS6.Link,event:(String)->Unit,
               visEnabled:Boolean):MiniBenchResult {
        require(pass!=ScaniaS6.Pass.ARCHIVE)
        return run(only,pass,link,event,{_,_->},visEnabled)
    }
    private fun run(only:String?,pass:ScaniaS6.Pass,link:ScaniaS6.Link,event:(String)->Unit,
             update:(MiniScanBlock,String)->Unit,visEnabled:Boolean=false):MiniBenchResult {
        val targets=ScaniaS6.targets(only,pass)
        val direct=pass==ScaniaS6.Pass.DIRECT
        val seven=pass==ScaniaS6.Pass.SEVEN
        if(!seven && pass!=ScaniaS6.Pass.ARCHIVE)event("S6_PASS_"+pass.name)
        val expected=targets.size
        var stage="PREPARE"
        var stoppedAt=""
        val rows=linkedMapOf<String,MiniScanBlock>()
        var listReceived=false
        var extended:List<String>?=null
        var firstIdentity:String?=null
        var visReserve=false
        val noData=mutableSetOf<String>()
        val closed=mutableSetOf<String>()
        fun publish(id:String,block:MiniScanBlock,message:String){
            rows[id]=block
            update(block,"Адрес "+rows.size+"/"+expected+" · "+message)
        }
        val progress=object:ScaniaS6.Progress{
            override fun starting(address:String){
                // An address may fail before it ever sends the DTC request.
                stage="PREPARE"
                visReserve=false
                extended=null
                firstIdentity=null
                listReceived=false
                publish(address,MiniScanBlock("S6_"+address,"ЭБУ "+address,emptyList(),false),
                    "Подключение · "+ScaniaS6.candidateTitle(address))
                event("S6_"+address+"_START")
            }
            override fun tryVisReserve():Boolean {
                if(!visEnabled)return false
                event("S6_VIS_RESERVE_1C")
                firstIdentity=null
                visReserve=true
                return true
            }
            override fun noData(address:String){
                noData.add(address)
                event("S6_"+address+"_ADAPTER_NO_DATA_255")
            }
            override fun identified(address:String,profile:ScaniaS6.Profile?){
                // Publish before a repeated ID, setup check or list can block.
                // Each starting() inserted a fresh row with an empty signature.
                val pending=rows.getValue(address)
                val note="Блок ответил на идентификацию. Список ошибок ещё не получен."
                publish(address,pending.copy(title=profile?.title ?: pending.title,responded=true,
                    ecuIdentity=profile?.let{it.tag+" · адрес "+address},readNote=note),
                    (profile?.title ?: ScaniaS6.candidateTitle(address))+" · "+note)
                event("S6_"+address+"_IDENTITY_RECEIVED")
                if(profile!=null)event("S6_"+address+"_PROFILE_MATCH")
            }
            override fun closed(address:String){
                closed.add(address)
                val pending=rows.getValue(address)
                // Publish scoped OEM text only after the matching close reply.
                // Raw codes remain visible if the close is interrupted.
                // ACC1 has the same provisional ACC dictionary. Its marker
                // alone does not establish a firmware-specific definition.
                val familyTitle=if(address=="19" && pending.title==ScaniaS6.ACC1_TITLE)
                    "Климат ACC" else pending.title
                val row=pending.copy(complete=listReceived,
                    oemReference=if(!direct && pending.responded && listReceived)
                        MiniScaniaFaultReference.scope(address,familyTitle,firstIdentity) else null)
                publish(address,row,row.title+" · "+row.summary)
                event(ScaniaS6.outcome(address,if(listReceived)row.codes else null,row.responded))
            }
        }
        if(seven)event("S6_GROUP_PGR7")
        if(only!=null)event("S6_TARGET_"+only)
        val finished=try {
            ScaniaS6.scanPass(only,pass,{cmd->
                stage=when {
                    cmd.startsWith("*66A_") -> "OPEN"
                    cmd.startsWith("*608_1A_") -> "IDENTITY"
                    cmd=="*608_17_FF_FF" -> "LIST"
                    cmd=="*607" -> "CLOSE"
                    cmd=="*203" && stage!="PREPARE" -> "STATUS"
                    else -> stage
                }
                if(cmd.startsWith("*66A_"))MiniProfileIndex.event("Scania",cmd)?.let{event(it)}
                link.ask(cmd).also{raw->
                    if(cmd=="*608_17_FF_FF"){
                        extended=records(raw)
                        if(extended==null && raw!="*255")event("S6_LIST_NOT_DECODED")
                    }
                    if(cmd=="*608_1A_80" && firstIdentity==null)firstIdentity=raw
                }
            },progress){id,title,codes,identified->
                val details=extended?.takeIf{rows->rows.map{it.substringBefore('\n')}==codes}
                extended=null
                listReceived=codes!=null
                val observed=rows.getValue(id)
                val row=MiniScanBlock("S6_"+id,title,details ?: codes.orEmpty(),false,responded=identified,
                    ecuIdentity=observed.ecuIdentity.takeIf{identified && title==observed.title},
                    readNote=if(id in noData && codes==null)CdpReadObservation.NO_DATA.label else null)
                val refused=title.endsWith("отказ открытия")
                publish(id,if(direct)row else MiniFaultOrigins.scania(row,id,visReserve),if(refused)title else title+" · завершение связи")
                if(refused)event("S6_"+id+"_OPEN_REFUSED")
                if(!direct && identified && title.startsWith("ЭБУ "))event("S6_"+id+"_UNKNOWN_VARIANT")
                codes.orEmpty().forEach{event("S6_"+id+"_DTC_"+it.substringAfterLast(' '))}
            }
            true
        }catch(e:Exception){
            val reason=when(e.message){
                "SCANIA_NO_FRAME" -> "NO_FRAME"
                "NOT_IDLE" -> "NOT_IDLE"
                "UNEXPECTED_REPLY" -> "UNEXPECTED_REPLY"
                else -> if(e is java.io.IOException)"IO_ERROR" else "INTERRUPTED"
            }
            val id=rows.keys.lastOrNull()
            if(id!=null){
                val row=rows.getValue(id)
                val step=when(stage){
                    "OPEN" -> "открытие связи"
                    "IDENTITY" -> "идентификация"
                    "STATUS" -> "проверка состояния адаптера"
                    "LIST" -> "чтение ошибок"
                    "CLOSE" -> "завершение связи"
                    else -> "подготовка адаптера"
                }
                stoppedAt=ScaniaS6.candidateTitle(id)+" · "+step
                event("S6_"+id+"_STOP_AT_"+stage)
                // A reply to identification survives a later transport failure.
                // Keep any already published codes and never promote an unfinished list.
                if(!listReceived && firstIdentity?.let{ScaniaS6.hasIdentity(it)}==true){
                    val note="Блок ответил на идентификацию. Чтение прервано."
                    publish(id,row.copy(responded=true,readNote=note),note)
                    event("S6_"+id+"_IDENTITY_ONLY")
                }
            }
            event("S6_STOP_"+reason)
            false
        }
        val skipped=targets.filterNot{it in rows}
        skipped.chunked(12).forEach{event("S6_NOT_STARTED_"+it.joinToString("_"))}
        val blocks=rows.values.toList()
        val read=blocks.count{it.complete}
        event(when{
            !finished -> "S6_INTERRUPTED"
            read==expected -> "S6_COMPLETE"
            else -> "S6_PARTIAL"
        })
        val note=buildList {
            add("Прочитано блоков · "+read)
            add("Адресов в плане · "+expected)
            if(seven || pass==ScaniaS6.Pass.EIGHT){
                val closedLists=blocks.filter{it.complete && it.responded}
                add("С ошибками · "+closedLists.count{it.codes.isNotEmpty()}+
                    ". Пустых списков · "+closedLists.count{it.codes.isEmpty()}+
                    ". Ответили без полного списка · "+blocks.count{it.responded && !it.listRead}+".")
            }
            if(direct)add("Запрос без идентификации. Сверьте исполнение блока и код по машине.")
            if(!finished){
                add("Опрос прерван. Завершение связи не подтверждено.")
                if(stoppedAt.isNotEmpty())add(stoppedAt)
                if(skipped.isNotEmpty()){
                    add("Не опрашивались · "+skipped.size)
                    skipped.forEach{add(ScaniaS6.candidateTitle(it))}
                }
            }
            blocks.forEach{add(it.title+" · "+it.summary+" "+it.codes.joinToString("\n"))}
        }.joinToString("\n")
        val allClosedNoData=finished && blocks.size==expected && read==0 &&
            blocks.all{it.id.removePrefix("S6_") in noData && it.id.removePrefix("S6_") in closed}
        return MiniBenchResult(if(finished && blocks.size==expected && read>0)MiniBenchOutcome.SPP_CONNECTED
            else if(allClosedNoData)MiniBenchOutcome.SPP_NO_ECU_DATA else MiniBenchOutcome.FAILED,
            note+if(allClosedNoData)"\nАдаптер ответил на команды и подтвердил закрытие. Это не ошибка Bluetooth и не ноль DTC." else "",blocks=blocks)
    }
}
