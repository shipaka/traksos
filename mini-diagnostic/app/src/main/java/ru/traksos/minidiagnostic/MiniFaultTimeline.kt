package ru.traksos.minidiagnostic

// Manual observations are distinct from verified ECU history. A repeated read
// is not a new occurrence. ECU occurrence count and local observation dates
// are independent; absent or partial replies do not clear a fault.
internal data class MiniFaultKey(val vehicleKey:String,val system:TruckSystem,val source:Int,val spn:Int,val fmi:Int)
internal data class MiniFaultObservation(val scanId:String,val atMs:Long,val key:MiniFaultKey,val active:Boolean,val ecuCount:Int?)
internal data class MiniFaultSummary(val key:MiniFaultKey,val firstMs:Long,val lastMs:Long,
    val observationCount:Int,val lastActive:Boolean,val ecuCount:Int?)
internal object MiniFaultTimeline {
    fun fromDm(vehicleKey:String,system:TruckSystem,scanId:String,atMs:Long,dm:TruckDm):List<MiniFaultObservation>{
        if(vehicleKey.isBlank() || system==TruckSystem.UNKNOWN || scanId.isBlank() || atMs<0)return emptyList()
        return dm.codes.mapNotNull{c->c.spn?.let{spn->
            MiniFaultObservation(scanId,atMs,MiniFaultKey(vehicleKey,system,dm.sourceAddress,spn,c.fmi),
                dm.kind==TruckDmKind.ACTIVE,c.occurrence)
        }}.distinctBy{it.key}
    }
    fun summarize(observations:List<MiniFaultObservation>,vehicleKey:String,system:TruckSystem?=null):List<MiniFaultSummary> =
        observations.filter{it.key.vehicleKey==vehicleKey && (system==null || it.key.system==system)}
            .groupBy{it.key}.map{(key,rows)->
                val unique=rows.distinctBy{it.scanId}.sortedBy{it.atMs}
                val first=unique.first();val last=unique.last()
                MiniFaultSummary(key,first.atMs,last.atMs,unique.size,last.active,last.ecuCount)
            }.sortedWith(compareByDescending<MiniFaultSummary>{it.lastActive}.thenByDescending{it.lastMs}
                .thenBy{it.key.system.name}.thenBy{it.key.source}.thenBy{it.key.spn}.thenBy{it.key.fmi})
}
