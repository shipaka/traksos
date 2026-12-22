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
    private class Verified(v:MiniSelectedRead,line:CdpJ1939Route):MiniNinePinRead(v){
        override val routes=listOf(line)
        override val vehicleCheck="По схеме именно этой машины подтверждена диагностическая сеть J1939 и её скорость."
        override val cableCheck="Схема кабеля подтверждает подключение этой сети к CDP+: "+line.label
        override val refusal="J1939_DOCUMENTS_NOT_CONFIRMED"
        override fun events()=listOf("J1939_ONCE_"+routes.single().name)
    }
    companion object {
        fun availableLines(v:MiniSelectedRead,configured:Boolean)=
            CdpJ1939Route.entries.filter { once(v,configured,it)!=null }

        fun once(v:MiniSelectedRead,configured:Boolean,line:CdpJ1939Route):MiniNinePinRead?{
            if(configured || v.system!=null || v.addressedProfiles().isNotEmpty() ||
                canSpecifyBus(v,false) || offer(v,false)!=null || MiniDocumentedRoute.offer(v)!=null ||
                MiniReadModels.routes(v).isNotEmpty() || line.routeCode=="BC")return null
            return Verified(v,line)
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
            return MiniInternationalRead.offer(v,false) ?: Paccar.offer(v)
        }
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
