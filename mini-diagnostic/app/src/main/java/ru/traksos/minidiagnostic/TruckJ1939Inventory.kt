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
        if(input.length>TruckOfflineReview.MAX_INPUT)return reject("Слишком длинная запись")
        val converted = if (input.trimStart().startsWith("(")) TruckCandumpImport.normalize(input) else null
        if (converted != null && converted.normalized == null)
            return reject(converted.issue ?: "Некорректная запись candump")
        val normalized = converted?.normalized ?: input
        val lines=normalized.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        if(lines.size !in 1..512)return reject("Нужно от 1 до 512 кадров")
        val nodes=sortedMapOf<Int,Node>()
        val receiver=TruckJ1939Bam()
        val addressed=TruckJ1939Cmdt()
        val cannotClaimNames=mutableSetOf<List<Byte>>()
        var last=-1L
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
        for((i,line) in lines.withIndex()) {
            val t=line.split(Regex("\\s+"))
            fun bad()=reject("Некорректная строка "+(i+1))
            if(t.size !in 3..10)return bad()
            val now=t[0].takeIf{it.matches(Regex("[0-9]{1,15}"))}?.toLongOrNull()?:return bad()
            if(now<last)return bad()
            last=now
            val id=t[1].takeIf{it.matches(Regex("[0-9A-Fa-f]{8}"))}?.toLongOrNull(16)
                ?.takeIf{it<=0x1FFFFFFF}?.toInt()?:return bad()
            val bytes=t.drop(2)
            if(bytes.any{!it.matches(Regex("[0-9A-Fa-f]{2}"))})return bad()
            val b=bytes.map{it.toInt(16).toByte()}.toByteArray()
            receiver.accept(id,true,true,b,now).forEach(::event)
            addressed.accept(id,true,true,b,now).forEach(::event)
            if(id and 0x03FFFF00!=0x00EEFF00)continue
            val sa=id and 255
            if(sa==254){
                cannotClaim++
                if(decodeName(b)!=null)cannotClaimNames.add(b.toList())
                continue
            }
            if(sa==255)continue
            val n=nodes.getOrPut(sa){Node()}
            val name=decodeName(b)
            if(name==null)n.invalidClaims++ else n.claims[b.toList()]=name
        }
        receiver.finish().forEach(::event)
        addressed.finish().forEach(::event)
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
                rows.add("Код производителя "+it.manufacturerCode+" · функция "+it.function+
                    " · экземпляр функции "+it.functionInstance+" · ECU instance "+it.ecuInstance+
                    " · система "+it.vehicleSystem+" / "+it.systemInstance+" · группа "+it.industryGroup+
                    " · динамический адрес "+if(it.arbitraryAddressCapable)"да" else "нет")
            }
            rows.add("DM1: "+n.activeReports+" · DM2: "+n.previousReports+" · неполных: "+n.incomplete)
        }
        return AutocomRecordedResult(when {
            partial -> AutocomRecordedOutcome.PARTIAL
            nodes.isEmpty() -> AutocomRecordedOutcome.UNRECOGNIZED
            else -> AutocomRecordedOutcome.DECODED
        },listOf("Наблюдаемых адресов: "+nodes.size+" · Cannot Claim: "+cannotClaim,
            "Исторические наблюдения одной шины, не список всех ЭБУ. DM не привязываются к модели по NAME; серийные поля скрыты.")+
            (converted?.let { listOf("Импорт candump: пропущено 11-битных кадров: "+it.skippedStandard) } ?: emptyList())+rows)
    }
}
