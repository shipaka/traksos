package ru.traksos.minidiagnostic

/** Selection is journal metadata, never a transport route or an ECU address. */
internal data class MiniSelectedRead private constructor(
    val make:String, val model:String, val year:Int, val system:TruckSystem?
) {
    val label:String get() = listOfNotNull(make,model,year.toString(),system?.title).joinToString(" · ")

    val journalSystem:String get() = system?.name ?: "NETWORK"

    /** Existing exact address profiles only; no mapping from arbitrary catalogue IDs. */
    fun addressedProfiles():List<AddressedFaultProfile> =
        AddressedVehicle.profiles(make,model,year).filter { profile ->
            system==null || when(profile) {
                AddressedFaultProfile.MR -> system==TruckSystem.ENGINE
                AddressedFaultProfile.BS -> system==TruckSystem.BRAKES
                AddressedFaultProfile.GS -> system==TruckSystem.TRANSMISSION
                AddressedFaultProfile.INS -> system==TruckSystem.INSTRUMENTS
                AddressedFaultProfile.SUSPENSION -> system==TruckSystem.SUSPENSION
                // No category assignment inferred for these named modules.
                else -> system==TruckSystem.UNKNOWN
            }
        }

    /** Reversible UTF-8 metadata in the existing bounded EVENT grammar.
     * Each field is numbered; the COMPLETE marker is emitted last. */
    fun journalEvents(profile:AddressedFaultProfile?=null,checkOnly:Boolean=false):List<String> {
        require(profile==null || profile in addressedProfiles())
        require(!checkOnly || profile!=null)
        require(profile==null || checkOnly || profile.canReadList)
        val fields=buildList {
            add("SELECTED_READ_V1")
            fun field(key:String,value:String) {
                value.toByteArray(Charsets.UTF_8).asList().chunked(20).forEachIndexed { index, bytes ->
                    add("SEL_${key}_${index.toString().padStart(3,'0')}_"+
                        bytes.joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0').uppercase()})
                }
            }
            field("MAKE",make);field("MODEL",model)
            add("SEL_YEAR_$year")
            add("SEL_SYSTEM_$journalSystem")
            add("SEL_MODE_${if(profile==null)"J1939_NETWORK" else if(checkOnly)"ADDRESSED_LINK" else "ADDRESSED_LIST"}")
            if(profile!=null)add("SEL_ECU_${profile.name}")
            add("SELECTED_READ_COMPLETE")
        }
        check(fields.all{it.matches(Regex("[A-Z0-9_]{1,64}"))})
        return fields
    }

    companion object {
        fun truck(kind:VehicleKind,truck:TruckCandidate?,model:String?,year:Int?,system:TruckSystem?):MiniSelectedRead? {
            if(kind!=VehicleKind.TRUCK || truck==null || model.isNullOrBlank() ||
                model !in truck.families || year==null || year !in TruckReadChoice.years) return null
            return MiniSelectedRead(truck.maker,model,year,system)
        }
        fun exact(vehicle:AddressedVehicle)=MiniSelectedRead(vehicle.make,vehicle.model,vehicle.year,null)
    }
}

/** Only diagnostic tabs share the block reader. Reference tabs stay offline. */
internal fun selectedTruckPanel(
    step:MiniMobileStep, feature:MiniDiagnosticFunction
):Boolean = when(step) {
    MiniMobileStep.FUNCTIONS -> true
    MiniMobileStep.DETAIL -> feature==MiniDiagnosticFunction.ERRORS || feature==MiniDiagnosticFunction.PARAMETERS
    else -> false
}
