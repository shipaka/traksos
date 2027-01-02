package ru.traksos.minidiagnostic

/** Selection is journal metadata, never a transport route or an ECU address. */
internal data class MiniSelectedRead private constructor(
    val make:String, val model:String, val year:Int, val system:TruckSystem?, private val fieldScan:Boolean=false,
    // On a grouped choice year indexes the canonical driver only. Never persist it as the actual year.
    val span:IntRange?=null
) {
    val yearLabel get()=span?.let(MiniConnectionYears::label) ?: year.toString()
    val exactYear get()=year.takeIf{span==null}
    fun inSpan(range:IntRange)=copy(span=range)
    private val yearEvent get()=span?.let{"RANGE_${it.first}_${it.last}"} ?: year.toString()
    val label:String get() = listOfNotNull(make,model,yearLabel,system?.title).joinToString(" · ")

    val journalSystem:String get() = system?.name ?: "NETWORK"

    fun withActrosScan()=if((system!=null || !MiniChassisApplications.isMp3(this)) &&
        AddressedVehicle.profiles(make,model,year).isEmpty())this else copy(fieldScan=true)

    // The recorded profiles belong to MP3 only. Numeric badges are admitted in the
    // scoped driver scan and retain the original badge in history, never in a command.
    private fun scanModel()=if(MiniChassisApplications.isMp3(this))"Actros MP3" else model

    /** Match the whole selected vehicle before looking at a system. */
    fun addressedProfiles():List<AddressedFaultProfile> =
        (if(fieldScan)AddressedVehicle.fieldProfiles(make,scanModel(),year)
        else AddressedVehicle.profiles(make,model,year)).filter {system==null || it.catalogSystem==system}

    fun forSystem(value:TruckSystem):MiniSelectedRead = copy(system=value)

    /** Reversible UTF-8 metadata in the existing bounded EVENT grammar.
     * Each field is numbered; the COMPLETE marker is emitted last. */
    fun journalEvents(profile:AddressedFaultProfile?=null,checkOnly:Boolean=false):List<String> {
        require(profile==null || profile in addressedProfiles())
        require(!checkOnly || profile!=null)
        require(profile==null || checkOnly || profile.canReadList)
        return journalTags(if(profile==null)"J1939_NETWORK" else if(checkOnly)"ADDRESSED_LINK" else "ADDRESSED_LIST",
            profile?.name)
    }

    /** Persist the chosen Scania vehicle and scope before opening Bluetooth.
     * This is operator metadata, not ECU identity or authorization to transmit. */
    fun scaniaJournalEvents(target:String?,seven:Boolean):List<String> =
        scaniaJournalEvents(target,if(seven)ScaniaS6.Pass.SEVEN else ScaniaS6.Pass.ARCHIVE)

    fun scaniaJournalEvents(target:String?,pass:ScaniaS6.Pass=ScaniaS6.Pass.ARCHIVE):List<String> {
        if(pass==ScaniaS6.Pass.SEVEN){
            require(target==null && system==null && MiniScaniaRead.supported(this))
            return journalTags("SCANIA_PGR7",null)+listOf("SCANIA_"+yearEvent+"_CAN250","SCANIA_ROUTES_7")
        }
        require(ScaniaS6.supports(make,model,year))
        require(target==null || ScaniaS6.acceptsAddress(target))
        return journalTags("SCANIA_OEM",target?.let{"S6_"+it})+
            listOf("SCANIA_"+yearEvent+"_CAN250","SCANIA_ROUTES_"+ScaniaS6.targets(target,pass).size)
    }

    private fun journalTags(mode:String,ecu:String?):List<String> {
        val fields=buildList {
            add("SELECTED_READ_V1")
            fun field(key:String,value:String) {
                value.toByteArray(Charsets.UTF_8).asList().chunked(20).forEachIndexed { index, bytes ->
                    add("SEL_${key}_${index.toString().padStart(3,'0')}_"+
                        bytes.joinToString(""){(it.toInt() and 255).toString(16).padStart(2,'0').uppercase()})
                }
            }
            field("MAKE",make);field("MODEL",model)
            add(if(span==null)"SEL_YEAR_$year" else "SEL_$yearEvent")
            add("SEL_SYSTEM_$journalSystem")
            add("SEL_MODE_$mode")
            if(ecu!=null)add("SEL_ECU_$ecu")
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

internal val AddressedFaultProfile.catalogSystem:TruckSystem get()=when(this){
    AddressedFaultProfile.FR -> TruckSystem.VEHICLE_CONTROL
    AddressedFaultProfile.GM -> TruckSystem.BODY
    AddressedFaultProfile.MR -> TruckSystem.ENGINE
    AddressedFaultProfile.BS -> TruckSystem.BRAKES
    AddressedFaultProfile.GS -> TruckSystem.TRANSMISSION
    AddressedFaultProfile.INS -> TruckSystem.INSTRUMENTS
    AddressedFaultProfile.SUSPENSION -> TruckSystem.SUSPENSION
    else -> TruckSystem.UNKNOWN
}
