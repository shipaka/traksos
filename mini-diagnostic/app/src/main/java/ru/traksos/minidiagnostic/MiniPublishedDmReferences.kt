package ru.traksos.minidiagnostic

// Source addresses are scoped to one capture and one bus. A user-supplied
// assignment is not proof of identity. Never apply one ECU to every source.
data class MiniPublishedDmContext(
    val catalog:MiniPublishedCatalog,
    val vehiclesBySource:Map<Int,MiniPublishedVehicle>,
    val now:Long
)
data class MiniPublishedDmReference(
    val sourceAddress:Int,val kind:TruckDmKind,val code:String,
    val title:String,val source:String,val revision:String,val sequence:Int
)
object MiniPublishedDmReferences {
    fun lookup(report:TruckDm,context:MiniPublishedDmContext):List<MiniPublishedDmReference>{
        if(report.sourceAddress !in 0..253||report.explicitNoCodes)return emptyList()
        val vehicle=context.vehiclesBySource[report.sourceAddress]?:return emptyList()
        return report.codes.mapNotNull { dtc ->
            val spn=dtc.spn
            if(dtc.legacyConversion||spn==null||spn !in 0..524287||dtc.fmi !in 0..31)return@mapNotNull null
            val code="$spn:${dtc.fmi}"
            val row=context.catalog.lookup(code,vehicle,context.now)?:return@mapNotNull null
            MiniPublishedDmReference(report.sourceAddress,report.kind,code,row.title,row.source,row.revision,context.catalog.sequence)
        }
    }
}
