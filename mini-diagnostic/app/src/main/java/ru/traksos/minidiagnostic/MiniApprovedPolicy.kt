package ru.traksos.minidiagnostic

// Display hints from the owner's examples, not proof of installed equipment.
// Exact generation/ECU identity is required before assigning an OEM acronym.
internal object MiniOemBlockLabels {
    fun hint(maker:String?,system:TruckSystem):String?=when(maker){
        "Scania" -> if(system==TruckSystem.VEHICLE_CONTROL)"COO · координатор (если установлен)" else null
        "Mercedes-Benz" -> if(system==TruckSystem.VEHICLE_CONTROL)"FR · управление движением (если установлен)" else null
        else -> null
    }
    fun display(maker:String?,system:TruckSystem):String=
        hint(maker,system)?.let{system.title+" · "+it}?:system.title
}
internal enum class MiniKnowledgeKind { CORE_CODES, AUXILIARY_GUIDANCE }
internal enum class MiniKnowledgeAction { BUNDLED_OR_UPDATE, FETCH_ON_DEMAND, OPTIONAL_DOWNLOAD, UNAVAILABLE }
internal object MiniKnowledgePolicy {
    // Core DTC code + brief definition must be bundled and independently updated.
    // Auxiliary guidance is cloud-first and optionally stored by selected make.
    // This policy does not imply that the server or signed bundles are deployed.
    fun action(kind:MiniKnowledgeKind,installed:Boolean,online:Boolean,explicitDownload:Boolean):MiniKnowledgeAction=when(kind){
        MiniKnowledgeKind.CORE_CODES -> if(installed||online)MiniKnowledgeAction.BUNDLED_OR_UPDATE else MiniKnowledgeAction.UNAVAILABLE
        MiniKnowledgeKind.AUXILIARY_GUIDANCE -> when{
            installed -> MiniKnowledgeAction.BUNDLED_OR_UPDATE
            !online -> MiniKnowledgeAction.UNAVAILABLE
            explicitDownload -> MiniKnowledgeAction.OPTIONAL_DOWNLOAD
            else -> MiniKnowledgeAction.FETCH_ON_DEMAND
        }
    }
    fun removable(kind:MiniKnowledgeKind)=kind==MiniKnowledgeKind.AUXILIARY_GUIDANCE
}
