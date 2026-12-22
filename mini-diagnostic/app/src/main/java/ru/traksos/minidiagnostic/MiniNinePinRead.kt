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

    companion object {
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
                "Чёрная колодка Type I, двигатель до 2017 модельного года, Vehicle CAN на C/D."),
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
                        in 2014..2015 -> Profile.TYPE1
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
