package ru.traksos.minidiagnostic

// NAME is a controller-application identifier, not a verified ECU part number.
// Never persist the unique identity number in a report or use NAME to authorize traffic.
data class TruckJ1939Name(val manufacturerCode:Int,val function:Int,val functionInstance:Int,
    val ecuInstance:Int,val vehicleSystem:Int,val systemInstance:Int,val industryGroup:Int,
    val arbitraryAddressCapable:Boolean)
object TruckJ1939Inventory {
    private fun u(b:Byte)=b.toInt() and 255
    fun decodeName(data:ByteArray):TruckJ1939Name? {
        if(data.size!=8 || data.all{u(it)==255} || data.all{u(it)==0} || u(data[6]) and 1!=0)return null
        return TruckJ1939Name((u(data[2]) ushr 5) or (u(data[3]) shl 3),u(data[5]),
            u(data[4]) ushr 3,u(data[4]) and 7,u(data[6]) ushr 1,
            u(data[7]) and 15,(u(data[7]) ushr 4) and 7,u(data[7]) and 128!=0)
    }
    private data class Node(val claims:MutableMap<List<Byte>,TruckJ1939Name> = linkedMapOf(),
        var invalidClaims:Int=0,var activeReports:Int=0,var previousReports:Int=0,var incomplete:Int=0)
    fun review(input:String):AutocomRecordedResult {
        fun reject(reason:String)=AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,listOf(reason))
        val parsed=when(val parsed=TruckCanCapture.parse(input)){
            is TruckCanCapture.Parsed.Invalid -> return reject(parsed.reason)
            is TruckCanCapture.Parsed.Valid -> parsed
        }
        val frames=parsed.frames
        val nodes=sortedMapOf<Int,Node>()
        val cannotClaimNames=mutableSetOf<List<Byte>>()
        var cannotClaim=0
        fun event(e:TruckCaptureEvent) {
            when(e) {
                is TruckCaptureEvent.Complete -> {
                    val n=nodes.getOrPut(e.report.sourceAddress){Node()}
                    if(e.report.kind==TruckDmKind.ACTIVE)n.activeReports++ else n.previousReports++
                }
                is TruckCaptureEvent.Incomplete -> nodes.getOrPut(e.sourceAddress){Node()}.incomplete++
            }
        }
        TruckCanCapture.observe(frames).forEach(::event)
        for(frame in frames){
            val id=frame.id
            val b=frame.payload
            if(id and 0x03FFFF00!=0x00EEFF00)continue
            val sa=id and 255
            if(sa==254){cannotClaim++;if(decodeName(b)!=null)cannotClaimNames.add(b.toList());continue}
            if(sa==255)continue
            val n=nodes.getOrPut(sa){Node()}
            val name=decodeName(b)
            if(name==null)n.invalidClaims++ else n.claims[b.toList()]=name
        }
        val seen=mutableMapOf<List<Byte>,MutableSet<Int>>()
        nodes.forEach{(sa,n)->n.claims.keys.forEach{seen.getOrPut(it){mutableSetOf()}.add(sa)}}
        var partial=cannotClaim>0
        val rows=mutableListOf<String>()
        nodes.forEach{(sa,n)->
            val moved=n.claims.keys.any{(seen[it]?.size?:0)>1 || it in cannotClaimNames}
            val conflict=n.claims.size>1 || moved || n.invalidClaims>0
            if(conflict || n.incomplete>0 || n.claims.isEmpty())partial=true
            rows.add("SA "+sa+" · "+when {
                conflict -> "Неоднозначный NAME / смена адреса / некорректная заявка"
                n.claims.isEmpty() -> "Диагностический ответ без NAME"
                else -> "Одна наблюдаемая заявка NAME; модель ЭБУ не определена"
            })
            if(!conflict)n.claims.values.singleOrNull()?.let {
                val hint=MiniJ1939NameIndex.summary(it)
                rows.add("Код производителя "+it.manufacturerCode+" · функция "+it.function+
                    " · экземпляр функции "+it.functionInstance+" · ECU instance "+it.ecuInstance+
                    " · система "+it.vehicleSystem+" / "+it.systemInstance+" · группа "+it.industryGroup+
                    " · динамический адрес "+(if(it.arbitraryAddressCapable)"да" else "нет")+
                    (if(hint.isEmpty() || cannotClaim>0) "" else " · По NAME · $hint"))
            }
            rows.add("DM1: "+n.activeReports+" · DM2: "+n.previousReports+" · неполных: "+n.incomplete)
        }
        return AutocomRecordedResult(when {
            partial -> AutocomRecordedOutcome.PARTIAL
            nodes.isEmpty() -> AutocomRecordedOutcome.UNRECOGNIZED
            else -> AutocomRecordedOutcome.DECODED
        },listOf("Наблюдаемых адресов: "+nodes.size+" · Cannot Claim: "+cannotClaim,
            "Исторические наблюдения одной шины, не список всех ЭБУ. DM не привязываются к модели по NAME; серийные поля скрыты.")+(parsed.skippedStandard?.let{listOf("Импорт candump: пропущено 11-битных кадров: "+it)}?:emptyList())+rows)
    }
}
