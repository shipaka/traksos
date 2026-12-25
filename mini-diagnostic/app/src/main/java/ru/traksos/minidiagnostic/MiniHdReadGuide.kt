package ru.traksos.minidiagnostic

/** Matching a field only proposes an existing snapshot. It cannot pick an ECU or a cable. */
internal data class MiniHdSuggestion(val group:ExtraSnapshot,val matching:Set<Int>)
internal data class MiniHdRequest(val vehicle:MiniSelectedRead,val group:ExtraSnapshot,val route:CdpJ1939Route) {
    fun validFor(current:MiniSelectedRead,routes:List<CdpJ1939Route>):Boolean {
        val system=vehicle.system ?: return false
        return current.system==null && current.forSystem(system)==vehicle && route in routes &&
            current.addressedProfiles().isEmpty() &&
            MiniHdReadGuide.forRespondingNetwork(vehicle).any{it.group==group}
    }

    fun events()=vehicle.journalEvents()+listOf("HD_NETWORK_V1","HD_GROUP_"+group.name)
}

internal object MiniHdReadGuide {
    private val rows by lazy {
        MINI_HD_ROWS.trim().lines().groupBy({line->
            val fields=line.split('|')
            fields[0] to TruckSystem.valueOf(fields[1])
        },{line->
            val fields=line.split('|')
            fields[2].toInt() to fields[3].split(',').map{it.toInt()}.toSet()
        }).mapValues{it.value.toMap()}
    }

    // Fixed standard groups only. A suggestion does not establish support for
    // any of the group's fields on a particular vehicle or software revision.
    private fun groups(system:TruckSystem)=when(system){
        TruckSystem.ENGINE -> listOf(ExtraSnapshot.COMMON,ExtraSnapshot.INTAKE,ExtraSnapshot.INJECTION,ExtraSnapshot.FUEL,ExtraSnapshot.FUEL_AIR_SERIES)
        TruckSystem.BRAKES -> listOf(ExtraSnapshot.BRAKE,ExtraSnapshot.WHEELS,ExtraSnapshot.LININGS,ExtraSnapshot.DRIVE)
        TruckSystem.TRANSMISSION -> listOf(ExtraSnapshot.GEAR)
        TruckSystem.INSTRUMENTS -> listOf(ExtraSnapshot.DRIVE,ExtraSnapshot.TACHO)
        TruckSystem.RETARDER -> listOf(ExtraSnapshot.RETARDER)
        TruckSystem.AFTERTREATMENT -> listOf(ExtraSnapshot.SCR,ExtraSnapshot.NOX,ExtraSnapshot.DOSING1,ExtraSnapshot.DOSING2)
        TruckSystem.SUSPENSION -> listOf(ExtraSnapshot.SUSPENSION)
        TruckSystem.VEHICLE_CONTROL -> listOf(ExtraSnapshot.DRIVE,ExtraSnapshot.POWER)
        TruckSystem.BODY -> listOf(ExtraSnapshot.PTO,ExtraSnapshot.BODY)
        TruckSystem.UNKNOWN -> emptyList()
    }

    // This is a read-only proposal after a responding ECU and independently
    // confirmed network. Standard decoder/PGNs do not depend on vehicle make.
    // Existing source and route guards in MiniHdRequest/parameterOrigin remain.
    fun forRespondingNetwork(vehicle:MiniSelectedRead,spns:Set<Int> = emptySet()):List<MiniHdSuggestion>{
        val system=vehicle.system ?: return emptyList()
        val scoped=suggest(vehicle,spns)
        val standard=groups(system).mapNotNull{group->
            val fields=MiniJ1939Parameters.signals.filter{it.pgn in group.keys}.map{it.spn}.toSet()
            if(fields.isEmpty())null else MiniHdSuggestion(group,fields.intersect(spns))
        }
        return (scoped+standard.filter{candidate->scoped.none{it.group==candidate.group}})
            .sortedByDescending{it.matching.size}
    }

    fun suggest(vehicle:MiniSelectedRead,spns:Set<Int> = emptySet()):List<MiniHdSuggestion>{
        val system=vehicle.system ?: return emptyList()
        val signals=rows[vehicle.make to system] ?: return emptyList()
        return groups(system).mapNotNull{group->
            val fields=group.keys.flatMap{signals[it].orEmpty()}
            if(fields.isEmpty())null else MiniHdSuggestion(group,fields.intersect(spns))
        }.sortedByDescending{it.matching.size}
    }
}
