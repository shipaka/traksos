package ru.traksos.minidiagnostic

// Index the same scoped repair cards; do not generate or infer new technical facts.
internal enum class MiniTechnicalSection(val title:String){
    LOCATION("Расположение элементов"),
    CHECKS("Порядок проверки"),
    MEASUREMENTS("Измерения"),
    WIRING("Проводка и контакты")
}
internal data class MiniTechnicalEntry(
    val row:TruckReferenceExportRow,val section:MiniTechnicalSection,val facts:List<String>
)
internal object MiniWorkshopTechnicalIndex {
    fun facts(repair:MiniRepairReference,section:MiniTechnicalSection):List<String> = when(section){
        MiniTechnicalSection.LOCATION -> listOf(repair.location)
        MiniTechnicalSection.CHECKS -> repair.checks
        MiniTechnicalSection.MEASUREMENTS -> repair.measurements
        MiniTechnicalSection.WIRING -> listOfNotNull(repair.wiring)
    }.map{it.trim()}.filter{it.isNotBlank()}.distinct()

    fun build(rows:List<TruckReferenceExportRow>,section:MiniTechnicalSection,
              resolve:(TruckReferenceExportRow)->MiniRepairReference? = MiniRepairSnapshotBridge::forRow):List<MiniTechnicalEntry> =
        rows.mapNotNull{row->
            if(MiniLinkedReferenceIndex.repairKey(row)==null)return@mapNotNull null
            val repair=resolve(row)?:return@mapNotNull null
            val values=facts(repair,section)
            if(values.isEmpty())null else MiniTechnicalEntry(row,section,values)
        }
    fun search(entries:List<MiniTechnicalEntry>,query:String):List<MiniTechnicalEntry>{
        val q=query.trim()
        if(q.length>100||q.any{it.isISOControl()})return emptyList()
        if(q.isEmpty())return entries
        val terms=q.split(Regex("\\s+"))
        return entries.filter{e->
            val searchable=listOf(e.row.code,e.row.description)+e.facts
            terms.all{term->searchable.any{it.contains(term,ignoreCase=true)}}
        }
    }
}
