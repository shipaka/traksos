package ru.traksos.minidiagnostic

// Offline interpretation of the original application's HeavyDuty selection
// results. This does not select physical pins, authorize or transmit commands.
internal enum class CdpHeavyDutyFamily { J1939, ISO15765, WWH_OBD }
internal data class CdpHeavyDutyProtocol(val family: CdpHeavyDutyFamily,
    val idBits: Int, val bitrateKbps: Int?)
internal sealed interface CdpHeavyDutyDecision {
    object SelectionRequested : CdpHeavyDutyDecision
    object InitializationRejected : CdpHeavyDutyDecision
    object Unknown : CdpHeavyDutyDecision
    data class Detected(val protocol: CdpHeavyDutyProtocol) : CdpHeavyDutyDecision
}
internal object CdpHeavyDutyDetection {
    // These are already normalized logical replies from a recorded exchange.
    fun prepare(reply: String): CdpHeavyDutyDecision = when (reply) {
        "1" -> CdpHeavyDutyDecision.SelectionRequested
        "0" -> CdpHeavyDutyDecision.InitializationRejected
        else -> CdpHeavyDutyDecision.Unknown
    }
    private val protocols = buildMap {
        put("SAE J1939-21", CdpHeavyDutyProtocol(CdpHeavyDutyFamily.J1939,29,null))
        for (bits in listOf(11,29)) for (rate in listOf(250,500)) {
            put("ISO 15765-4 (CAN $bits-$rate)",CdpHeavyDutyProtocol(CdpHeavyDutyFamily.ISO15765,bits,rate))
            put("ISO 27145-4 (CAN $bits-$rate)",CdpHeavyDutyProtocol(CdpHeavyDutyFamily.WWH_OBD,bits,rate))
        }
    }
    fun selection(reply: String): CdpHeavyDutyDecision = protocols[reply]
        ?.let { CdpHeavyDutyDecision.Detected(it) } ?: CdpHeavyDutyDecision.Unknown
}

// Strict, normalized TX/RX excerpts only. A protocol name without its own
// preparation and selection exchange is never associated with a prior route.
internal object CdpRecordedSelection {
    fun review(frames:List<Pair<Boolean,String>>):List<String> {
        val out=mutableListOf<String>()
        val names=linkedSetOf<CdpHeavyDutyProtocol>()
        fun at(i:Int,tx:Boolean)=frames.getOrNull(i)?.takeIf{it.first==tx}?.second
        fun rx(i:Int)=at(i,false)?.takeIf{it.startsWith("*")}?.drop(1)
        for(i in frames.indices) {
            val tx=at(i,true)?:continue
            val overlap=at(i-1,true)!=null || at(i+2,false)!=null
            if(tx=="*650") {
                val prepared=if(overlap)null else rx(i+1)?.let(CdpHeavyDutyDetection::prepare)
                when(prepared){
                    CdpHeavyDutyDecision.InitializationRejected->out.add("HeavyDuty · подготовка отклонена")
                    CdpHeavyDutyDecision.SelectionRequested->if(at(i+2,true)!="*652_9_8")
                        out.add("HeavyDuty · нет связанного выбора протокола")
                    else->out.add("HeavyDuty · подготовка не подтверждена")
                }
            } else if(tx=="*652_9_8") {
                val linked=!overlap && at(i-3,true)==null && at(i-2,true)=="*650" && rx(i-1)=="1"
                val selected=if(linked)
                    rx(i+1)?.let(CdpHeavyDutyDetection::selection) as? CdpHeavyDutyDecision.Detected else null
                if(selected==null) {
                    out.add(if(linked && rx(i+1)=="1")"HeavyDuty · выбор принят адаптером, название протокола не получено" else "HeavyDuty · нет однозначного результата выбора")
                    continue
                }
                val p=selected.protocol
                names.add(p)
                val family=when(p.family){
                    CdpHeavyDutyFamily.J1939->"J1939-21"
                    CdpHeavyDutyFamily.ISO15765->"ISO 15765-4"
                    CdpHeavyDutyFamily.WWH_OBD->"WWH-OBD · ISO 27145-4"
                }
                out.add("HeavyDuty · $family · CAN ${p.idBits} бит · "+
                    (p.bitrateKbps?.let{"$it кбит/с"}?:"скорость не указана"))
            } else if(tx=="*652" && !overlap && at(i-2,true)=="*650" && rx(i-1)=="1" && rx(i+1)=="1"){
                out.add("HeavyDuty · отдельный выбор 652 принят адаптером, название протокола не получено")
            } else {
                val route=CdpJ1939Route.entries.find{it.initCommand==tx}?:continue
                val status=when(if(overlap)null else rx(i+1)){
                    "!"->"отказ открытия"
                    "2"->"открытие принято, чтение DM1 проверяется отдельно"
                    else->"открытие не подтверждено"
                }
                out.add("Попытка J1939 · ${route.label} · $status")
            }
        }
        if(out.isEmpty())return emptyList()
        if(names.size>1)out.add("Есть разные результаты выбора. Сверьте границы сеансов.")
        out.add("Скорость и контакты отдельной попытки J1939 не переносятся на ответ HeavyDuty. Чтение ЭБУ не подтверждено.")
        return out.distinct()
    }
}
