package ru.traksos.minidiagnostic

// Catalog navigation only: exact maker/family equality or an explicit existing
// part association. Never infer live compatibility or replacement equivalence.
internal object MiniPartModuleIndex {
    private val targets = CoverageRoadmap.targets.associateBy { it.id }
    private val byFamily = CoverageRoadmap.targets.groupBy { it.maker to it.model }
    fun targetsFor(row:EcuPartReference):List<ResearchTarget> {
        if(row.vehicle != VehicleKind.TRAILER || row.role == PartRole.SLAVE || row.role == PartRole.KIT) return emptyList()
        val exact = byFamily[row.maker to row.family].orEmpty()
        val explicit = CatalogModuleParts.targetIds(row.part).mapNotNull { targets[it] }
            .filter { it.maker == row.maker }
        return (exact + explicit).distinctBy { it.id }
    }
    private val byTarget by lazy {
        MiniPartCatalog.entries.flatMap { row -> targetsFor(row).map { it.id to row } }
            .groupBy({it.first},{it.second})
    }
    fun partsFor(targetId:String):List<EcuPartReference> = byTarget[targetId].orEmpty()
    fun catalogNumbers(targetId:String):List<CatalogModulePart> =
        if(targetId in targets) CatalogModuleParts.forTarget(targetId) else emptyList()
}
