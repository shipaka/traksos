package ru.traksos.minidiagnostic

/** Approval belongs to this selection and attempt only. Never persist it in scan.routes. */
internal sealed class MiniNinePinRead(val vehicle:MiniSelectedRead) {
    abstract val vehicleCheck:String
    abstract val cableCheck:String
    abstract val refusal:String
    protected abstract val routes:List<CdpJ1939Route>
    val lineCount get()=routes.size
    abstract fun events():List<String>
    private var pending=true

    fun consume(current:MiniSelectedRead?,ready:Boolean,vehicleVerified:Boolean,
                cableVerified:Boolean,configured:Boolean):MiniAutoRead.Network? {
        if(!pending)return null
        pending=false
        if(!ready || vehicle!=current || configured || !vehicleVerified || !cableVerified)return null
        return MiniAutoRead.resolve(vehicle,null,routes) as? MiniAutoRead.Network
    }

    // DTNA TS 1033683, pp. 1, 8, 9. Year and connector colour cannot select a bus.
    private class Cascadia(v:MiniSelectedRead,val network:CascadiaBus):MiniNinePinRead(v){
        override val vehicleCheck="По схеме шасси это Cascadia старой архитектуры (не New Cascadia), на C/D указана "+network.title+"."
        override val cableCheck="Совместимый с CDP+ переходник на 9 контактов соединяет C/D с 6/14 соответственно. H/J не объединены с C/D."
        override val refusal="CASCADIA_NOT_CONFIRMED"
        override val routes=listOf(network.route)
        override fun events()=listOf("CASCADIA_"+network.name+"_VERIFIED","CASCADIA_CD_614_VERIFIED")
    }
    enum class CascadiaBus(val title:String,val route:CdpJ1939Route){
        OPEN("J1939 Open · 250 кбит/с",CdpJ1939Route.CAN_6_14_250),
        HIGH("H1939 · 500 кбит/с",CdpJ1939Route.CAN_6_14_500)
    }
    private class Verified(v:MiniSelectedRead,lines:List<CdpJ1939Route>):MiniNinePinRead(v){
        override val routes=lines.toList()
        override val vehicleCheck="Для этой машины проверены все выбранные диагностические сети J1939 и их скорости."+MiniAdditionalJ1939.confirmation(v).let{if(it==null)"" else "\n"+it}
        override val cableCheck="Кабель подключает выбранные сети к CDP+ по схеме\n"+routes.joinToString("\n"){it.label}
        override val refusal="J1939_DOCUMENTS_NOT_CONFIRMED"
        override fun events()=routes.map{"J1939_ONCE_"+it.name}
    }
    companion object {
        fun availableLines(v:MiniSelectedRead,configured:Boolean)=
            CdpJ1939Route.entries.filter { once(v,configured,it)!=null }

        fun once(v:MiniSelectedRead,configured:Boolean,line:CdpJ1939Route):MiniNinePinRead?{
            if(MiniAdditionalJ1939.requiresConfirmedDirect(v) && line.pins!="6/14")return null
            if(configured || v.system!=null || v.addressedProfiles().isNotEmpty() ||
                canSpecifyBus(v,false) || offer(v,false)!=null || MiniDocumentedRoute.offer(v)!=null ||
                MiniReadModels.routes(v).isNotEmpty() || line.routeCode=="BC")return null
            return Verified(v,listOf(line))
        }
        // One speed per physical pair. Never infer a second bus or retain consent.
        fun verifiedLines(v:MiniSelectedRead,configured:Boolean,lines:List<CdpJ1939Route>):MiniNinePinRead? {
            if(lines.isEmpty() || lines.distinctBy{it.routeCode}.size!=lines.size)return null
            if(lines.any{once(v,configured,it)==null})return null
            return Verified(v,lines)
        }
        fun secondary(v:MiniSelectedRead,configured:Boolean):MiniNinePinRead? {
            if(configured || v.system!=null || v.year !in 2017..2026 || v.addressedProfiles().isNotEmpty())return null
            return when(v.make to v.model){
                "Kenworth" to "T680","Kenworth" to "T880","Peterbilt" to "579" ->
                    Paccar(v,Paccar.Profile.SECONDARY)
                else -> null
            }
        }
        fun canSpecifyBus(v:MiniSelectedRead,configured:Boolean)= !configured && v.system==null &&
            v.make=="Freightliner" && v.model=="Cascadia" && v.addressedProfiles().isEmpty()
        fun cascadia(v:MiniSelectedRead,configured:Boolean,bus:CascadiaBus):MiniNinePinRead? =
            if(canSpecifyBus(v,configured)) Cascadia(v,bus) else null
        fun offer(v:MiniSelectedRead,configured:Boolean):MiniNinePinRead? {
            if(configured || v.system!=null || v.addressedProfiles().isNotEmpty())return null
            if(MiniAdditionalJ1939.isuzu(v))return Isuzu2021(v)
            return MiniInternationalRead.offer(v,false) ?: Paccar.offer(v)
        }
    }

    private class Isuzu2021(v:MiniSelectedRead):MiniNinePinRead(v){
        override val vehicleCheck="США/Канада, Isuzu NQR/NRR Class 5, бензиновый двигатель PSI, 2021 модельный год. Круглый диагностический разъём: J1939 500 на C/D. Не ISO-CAN 7/9 и не фирменная сеть H/J."
        override val cableCheck="Проверен совместимый переходник CDP+: C → 6, D → 14, питание и масса соответствуют схеме; другие пары не объединены."
        override val refusal="ISUZU_N_GAS_NOT_CONFIRMED"
        override val routes=listOf(CdpJ1939Route.CAN_6_14_500)
        override fun events()=listOf("ISUZU_N_GAS_MY2021_VERIFIED","ISUZU_CD_614_500_VERIFIED")
    }

    /** Only the documented vehicle-side pair routed to CDP+ 6/14. Never infer
     * the International H/J mapping, even for the same connector colour. */
    private class Paccar(v:MiniSelectedRead,private val profile:Profile):MiniNinePinRead(v){
        enum class Profile(val pair:String,val route:CdpJ1939Route,val check:String){
            TYPE1("C/D",CdpJ1939Route.CAN_6_14_250,
                "Чёрная колодка Type I, двигатель до 2017 модельного года, Vehicle CAN на C/D. При зелёной колодке или неизвестном годе двигателя отмените проверку."),
            SECONDARY("F/G",CdpJ1939Route.CAN_6_14_250,
                "Зелёный Type II, двигатель с 2017 модельного года. По схеме Vehicle CAN 250 на F/G."),
            TYPE2("C/D",CdpJ1939Route.CAN_6_14_500,
                "Зелёная колодка Type II, двигатель с 2017 модельного года, OBD CAN на C/D."),
            LEGACY("F/G",CdpJ1939Route.CAN_6_14_250,
                "Зелёная колодка, шасси Legacy с двигателем Cummins, сеть VCAN на F/G."),
            NEW_GEN("C/D",CdpJ1939Route.CAN_6_14_500,
                "Зелёная колодка, шасси New Generation с двигателем Cummins, сеть VCAN2 на C/D.")
        }
        override val vehicleCheck="США или Канада, дизель, штатный 9-контактный разъём. "+profile.check
        override val cableCheck="Проверена схема совместимого с CDP+ переходника. От машины "+
            profile.pair+" идут на 6/14 соответственно. Пары не объединены."
        override val refusal="PACCAR_NOT_CONFIRMED"
        override val routes=listOf(profile.route)
        override fun events()=listOf("PACCAR_"+profile.name+"_VERIFIED",
            "PACCAR_"+profile.pair.replace("/","")+"_614_VERIFIED")

        companion object {
            fun offer(v:MiniSelectedRead):MiniNinePinRead? {
                val p=when(v.make to v.model){
                    "Kenworth" to "T680","Kenworth" to "T880","Peterbilt" to "579" -> when(v.year){
                        in 2014..2016 -> Profile.TYPE1 // MY2017 engines can occur in 2016. Require Type I and pre-MY2017.
                        in 2017..2026 -> Profile.TYPE2
                        else -> return null
                    }
                    "Kenworth" to "T800","Peterbilt" to "367" ->
                        if(v.year in 2017..2026)Profile.LEGACY else return null
                    "Peterbilt" to "567" ->
                        if(v.year in 2017..2026)Profile.NEW_GEN else return null
                    else -> return null
                }
                return Paccar(v,p)
            }
        }
    }
}

/** A suggestion for the picker only. Never retain the consumed cable approval. */
internal fun MiniSelectedRead.networkSuggestion(
    attempted:Set<CdpJ1939Route>, events:List<String>, reply:MiniBenchResult, stored:Boolean=true
):List<CdpJ1939Route> {
    val lines=attempted.toList()
    if(reply.outcome!=MiniBenchOutcome.SPP_CONNECTED || reply.transportIssue || reply.journalIssue ||
        lines.isEmpty() || reply.blocks.isEmpty())return emptyList()
    val verified=MiniNinePinRead.verifiedLines(this,false,lines) ?: return emptyList()
    if(events.filter{it.startsWith("J1939_ONCE_")}!=verified.events())return emptyList()
    val seen=mutableSetOf<CdpJ1939Route>()
    for(row in reply.blocks){
        if(!row.complete || row.activeResult==null || (row.storedResult!=null)!=stored)return emptyList()
        seen.add(row.repeatLine(lines) ?: return emptyList())
    }
    return if(seen==attempted)lines else emptyList()
}
