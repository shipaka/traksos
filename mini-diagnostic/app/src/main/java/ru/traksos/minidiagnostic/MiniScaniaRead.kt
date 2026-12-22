package ru.traksos.minidiagnostic

/** One request chain per address. Publish codes as soon as received, but a
 * successful empty list needs the matching end-of-session reply as well. */
internal object MiniScaniaRead {
    fun supported(vehicle:MiniSelectedRead?):Boolean = vehicle!=null &&
        ScaniaS6.supports(vehicle.make,vehicle.model,vehicle.year)

    fun read(only:String?, link:ScaniaS6.Link, event:(String)->Unit,
             update:(MiniScanBlock,String)->Unit):MiniBenchResult {
        require(only==null || ScaniaS6.acceptsAddress(only))
        val expected=if(only==null)ScaniaS6.routeCount() else 1
        val rows=linkedMapOf<String,MiniScanBlock>()
        var listReceived=false
        fun publish(id:String,block:MiniScanBlock,message:String){
            rows[id]=block
            update(block,"Блок "+rows.size+"/"+expected+" · "+message)
        }
        val progress=object:ScaniaS6.Progress{
            override fun starting(address:String){
                listReceived=false
                publish(address,MiniScanBlock("S6_"+address,"ЭБУ "+address,emptyList(),false),
                    "Подключение к ЭБУ "+address)
                event("S6_"+address+"_START")
            }
            override fun closed(address:String){
                val row=rows.getValue(address).copy(complete=listReceived)
                publish(address,row,row.title+" · "+row.summary)
                event(ScaniaS6.outcome(address,if(listReceived)row.codes else null,row.responded))
            }
        }
        if(only!=null)event("S6_TARGET_"+only)
        val finished=try {
            ScaniaS6.scan(only,link,progress){id,title,codes,identified->
                listReceived=codes!=null
                val row=MiniScanBlock("S6_"+id,title,codes.orEmpty(),false,responded=identified)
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
            blocks.forEach{add(it.title+" · "+it.summary+" "+it.codes.joinToString())}
        }.joinToString("\n")
        return MiniBenchResult(if(finished && blocks.size==expected && read>0)MiniBenchOutcome.SPP_CONNECTED
            else MiniBenchOutcome.FAILED,note,blocks=blocks)
    }
}
