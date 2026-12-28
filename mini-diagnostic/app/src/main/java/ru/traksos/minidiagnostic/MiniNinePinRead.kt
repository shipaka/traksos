package ru.traksos.minidiagnostic

/** Approval belongs to this selection and attempt only. Never persist it in scan.routes. */
internal sealed class MiniNinePinRead(val vehicle:MiniSelectedRead) {
    abstract val vehicleCheck:String
    abstract val cableCheck:String
    abstract val refusal:String
    protected abstract val routes:List<CdpJ1939Route>
    val lineCount get()=routes.size
    val candidateLines get()=routes.toList()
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
    // DTNA SS 3142-FTL pp.1,3: built from 9/9/2019, J1939 500; TSB 54-366 Fig.19: C+, D-.
    // https://static.nhtsa.gov/odi/tsbs/2024/MC-10252340-0001.pdf
    // https://static.nhtsa.gov/odi/tsbs/2024/MC-11010169-0001.pdf#page=15
    private class NewCascadia(v:MiniSelectedRead):MiniNinePinRead(v){
        override val vehicleCheck="Пилот · США/Канада. New Cascadia P4 (не 5-е поколение), выпущен не ранее 09.09.2019. Cummins diesel, Eaton Endurant/UltraShift или Allison, Bendix side radar и RP1226 (6TS/786). Штатный круглый зелёный диагностический разъём 9-pin, J1939 500 на C/D. Не 16-pin и не UDS H/J."
        override val cableCheck="Совместимый с CDP+ переходник соединяет C (+) с 6 и D (-) с 14. Другие пары не объединены."
        override val refusal="CASCADIA_P4_NOT_CONFIRMED"
        override val routes=listOf(CdpJ1939Route.CAN_6_14_500)
        override fun events()=listOf("CASCADIA_P4_500_VERIFIED","CASCADIA_P4_CD_614_VERIFIED")
    }
    // CA6SM4 engine maintenance manual V2.0 (03/2021), §§6.8, 7.4.1 pp.89,97–98:
    // CAN2 is J1939 250 at 3H/11L on DLC, labeled communication; CAN1 6/14 is ISO15765-4 500 diagnosis.
    // FAW OEM 08.11.2023 https://www.fawtrucks-global.com/EN/INDUSTRY%20NEWS/584.html
    // Actual DM1/DM2 response, chassis wiring and cable still require confirmation.
    private class FawLNG(v:MiniSelectedRead):MiniNinePinRead(v){
        override val vehicleCheck="Пилот · Китайское исполнение FAW "+v.model.substringBefore(" · ")+", LNG, 530 л.с., семейство CA6SM4 (J7: CA6SM4-53E61). По схеме именно этого шасси сеть J1939 CAN2 на диагностической колодке: 3H/11L, 250 кбит/с. Ответы DM1/DM2 ещё не подтверждены. CAN1 6/14 (ISO15765-4 500) сюда не относится. Не дизель."
        override val cableCheck="Совместимый с CDP+ прямой кабель соединяет 3 с 3 и 11 с 11; питание и масса соответствуют схеме. Пары не объединены."
        override val refusal="FAW_CA6SM4_NOT_CONFIRMED"
        override val routes=listOf(CdpJ1939Route.CAN_3_11_250)
        override fun events()=listOf("FAW_CA6SM4_LNG_VERIFIED","FAW_CAN2_311_250_VERIFIED")
    }
    private class Pilot(v:MiniSelectedRead,private val profile:MiniPilotJ1939.Profile):MiniNinePinRead(v){
        override val vehicleCheck="Пилот · "+profile.check
        override val cableCheck=profile.cable
        override val refusal="J1939_PILOT_NOT_CONFIRMED"
        override val routes=listOf(profile.route)
        override fun events()=listOf("J1939_PILOT_"+profile.event,"J1939_PILOT_LINE_"+profile.route.name)
    }
    private class Verified(v:MiniSelectedRead,lines:List<CdpJ1939Route>):MiniNinePinRead(v){
        override val routes=lines.toList()
        override val vehicleCheck="Для этой машины проверены все выбранные диагностические сети J1939 и их скорости."+(MiniShacmanRead.offer(v)?.note ?: MiniAdditionalJ1939.confirmation(v)).let{if(it==null)"" else "\n"+it}
        override val cableCheck="Кабель подключает выбранные сети к CDP+ по схеме\n"+routes.joinToString("\n"){it.label}
        override val refusal="J1939_DOCUMENTS_NOT_CONFIRMED"
        override fun events()=routes.map{"J1939_ONCE_"+it.name}
    }
    companion object {
        const val NEW_CASCADIA_MODEL="Cascadia · P4 Cummins · J1939 500 C/D"
        // Conservative model-year picker. Build date and hardware are separately confirmed.
        val newCascadiaYears=2020..2024
        fun newCascadiaLabel(make:String?,model:String?)=make=="Freightliner" && model==NEW_CASCADIA_MODEL
        val fawModels=listOf("J7 · LNG CA6SM4-53E61 · J1939 CAN2","J6V · LNG CA6SM4 · J1939 CAN2")
        // The OEM announcement describes these 530 hp variants in 2023 only.
        val fawYears=2023..2023
        fun fawLabel(make:String?,model:String?)=make=="FAW" && fawModels.any{it==model}
        fun availableLines(v:MiniSelectedRead,configured:Boolean)=
            CdpJ1939Route.entries.filter { once(v,configured,it)!=null }

        fun once(v:MiniSelectedRead,configured:Boolean,line:CdpJ1939Route):MiniNinePinRead?{
            if(MiniShacmanRead.offer(v)!=null && (v.model!="X6000" ||
                line !in listOf(CdpJ1939Route.CAN_6_14_500,CdpJ1939Route.CAN_3_11_500)))return null
            if(MiniEngineNetwork.find(v)!=null)return null // one-use documented offer only
            if(MiniPilotJ1939.pilot(v.make,v.model) || MiniSelectedSae.documentCandidateAlias(v))return null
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
            MiniLegacyCdRead.offer(v)?.let{return it}
            if(newCascadiaLabel(v.make,v.model))
                return if(v.year in newCascadiaYears)NewCascadia(v) else null
            if(fawLabel(v.make,v.model))return if(v.year in fawYears)FawLNG(v) else null
            if(MiniPilotJ1939.exactLabel(v.make,v.model))return MiniPilotJ1939.offer(v)?.let{Pilot(v,it)}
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
