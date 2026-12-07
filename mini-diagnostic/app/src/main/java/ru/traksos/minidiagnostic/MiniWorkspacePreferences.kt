package ru.traksos.minidiagnostic

// Persist only UI choices; never transport handles, active sessions, or permission grants.
internal object MiniWorkspacePreferences {
    fun defaults(system:TruckSystem):Set<String> =
        if(system==TruckSystem.ENGINE)setOf("rail","low_fuel","boost")
        else MiniParameterCatalog.graphs(system).take(1).map{it.id}.toSet()

    fun selection(system:TruckSystem,raw:String?):Set<String>{
        val allowed=MiniParameterCatalog.graphs(system).map{it.id}.toSet()
        if(raw==null)return defaults(system).filter{it in allowed}.toSet()
        if(raw.length>1024)return defaults(system).filter{it in allowed}.toSet()
        return raw.split(',').filter{it in allowed}.distinct().take(6).toSet()
    }
    fun restoredLabel(value:String?,allowed:List<String>):String? =
        value?.takeIf{it in allowed}

    fun restoredStep(step:MiniMobileStep,vehicleValid:Boolean):MiniMobileStep =
        if(!vehicleValid && step in listOf(MiniMobileStep.SYSTEM,MiniMobileStep.FUNCTIONS,MiniMobileStep.DETAIL))
            MiniMobileStep.VEHICLE else step

    // Resume UI navigation only. An open adapter is not an ECU session.
    fun resumeStep(step:MiniMobileStep,vehicleValid:Boolean,linkOpen:Boolean):MiniMobileStep? =
        if(step==MiniMobileStep.ADAPTER){
            if(linkOpen)MiniMobileStep.VEHICLE else null
        }else restoredStep(step,vehicleValid)

    // A saved choice is only a preference. It must resolve uniquely in the
    // current paired-device list, and cannot authorize a connection.
    fun manualDeviceIndex(address:String?,paired:List<String?>):Int? {
        if(address.isNullOrBlank())return null
        return paired.indices.filter{paired[it]==address}.singleOrNull()
    }

    fun duration(seconds:Int):Int=seconds.coerceIn(1,60)
}
