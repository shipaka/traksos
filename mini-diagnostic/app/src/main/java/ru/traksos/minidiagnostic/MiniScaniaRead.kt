package ru.traksos.minidiagnostic

/** One request chain per address. Publish codes as soon as received, but a
 * successful empty list needs the matching end-of-session reply as well. */
internal object MiniScaniaRead {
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
        require(only==null || ScaniaS6.acceptsAddress(only))
        val expected=if(only==null)ScaniaS6.routeCount() else 1
        val rows=linkedMapOf<String,MiniScanBlock>()
        var listReceived=false
        var extended:List<String>?=null
        var firstIdentity:String?=null
        val noData=mutableSetOf<String>()
        val closed=mutableSetOf<String>()
        fun publish(id:String,block:MiniScanBlock,message:String){
            rows[id]=block
            update(block,"Блок "+rows.size+"/"+expected+" · "+message)
        }
        val progress=object:ScaniaS6.Progress{
            override fun starting(address:String){
                // An address may fail before it ever sends the DTC request.
                extended=null
                firstIdentity=null
                listReceived=false
                publish(address,MiniScanBlock("S6_"+address,"ЭБУ "+address,emptyList(),false),
                    "Подключение к ЭБУ "+address)
                event("S6_"+address+"_START")
            }
            override fun noData(address:String){
                noData.add(address)
                event("S6_"+address+"_ADAPTER_NO_DATA_255")
            }
            override fun closed(address:String){
                closed.add(address)
                val pending=rows.getValue(address)
                // Publish scoped OEM text only after the matching close reply.
                // Raw codes remain visible if the close is interrupted.
                val row=pending.copy(complete=listReceived,
                    oemReference=if(pending.responded && listReceived)
                        MiniScaniaFaultReference.scope(address,pending.title,firstIdentity) else null)
                publish(address,row,row.title+" · "+row.summary)
                event(ScaniaS6.outcome(address,if(listReceived)row.codes else null,row.responded))
            }
        }
        if(only!=null)event("S6_TARGET_"+only)
        val finished=try {
            ScaniaS6.scan(only,{cmd->link.ask(cmd).also{raw->
                if(cmd=="*608_17_FF_FF")extended=records(raw)
                if(cmd=="*608_1A_80" && firstIdentity==null)firstIdentity=raw
            }},progress){id,title,codes,identified->
                val details=extended?.takeIf{rows->rows.map{it.substringBefore('\n')}==codes}
                extended=null
                listReceived=codes!=null
                val row=MiniScanBlock("S6_"+id,title,details ?: codes.orEmpty(),false,responded=identified,readNote=if(id in noData && codes==null)CdpReadObservation.NO_DATA.label else null)
                val refused=title.endsWith("отказ открытия")
                publish(id,row,if(refused)title else title+" · завершение связи")
                if(refused)event("S6_"+id+"_OPEN_REFUSED")
                if(identified && title.startsWith("ЭБУ "))event("S6_"+id+"_UNKNOWN_VARIANT")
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
            event("S6_STOP_"+reason)
            false
        }
        val blocks=rows.values.toList()
        val read=blocks.count{it.complete}
        event(when{
            !finished -> "S6_INTERRUPTED"
            read==expected -> "S6_COMPLETE"
            else -> "S6_PARTIAL"
        })
        val note=buildList {
            add("Прочитано блоков · "+read+" из "+expected)
            if(!finished){
                add("Опрос прерван. Завершение связи не подтверждено.")
                if(expected>blocks.size)add("Не опрашивались · "+(expected-blocks.size))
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
